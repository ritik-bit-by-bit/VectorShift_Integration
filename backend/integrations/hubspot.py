# hubspot.py

import json
import secrets
from fastapi import Request, HTTPException
from fastapi.responses import HTMLResponse
import httpx
import asyncio
import base64
import requests
from integrations.integration_item import IntegrationItem

from redis_client import add_key_value_redis, get_value_redis, delete_key_redis

# HubSpot OAuth credentials - replace with your own for testing
# Get these from: https://app.hubspot.com/developer-apps
# 1. Create a new app
# 2. Go to "Auth" tab
# 3. Copy Client ID and Client Secret
# 4. Set Redirect URL to: http://localhost:8000/integrations/hubspot/oauth2callback
CLIENT_ID = '70a456d7-0d11-41c0-b06f-eb540e54018f'  # Replace with your HubSpot app client ID from Auth tab
CLIENT_SECRET = '09f44539-f2e3-442e-a009-152392b075ed'  # Replace with your HubSpot app client secret from Auth tab
REDIRECT_URI = 'http://localhost:8000/integrations/hubspot/oauth2callback'
# HubSpot requires specific CRM scopes - using the correct scope format
# Requesting only the scopes that are available in your HubSpot app
# Note: tickets.read is not available, so we're only requesting contacts, companies, and deals
# HubSpot requires 'oauth' scope to be included along with other scopes
# IMPORTANT: These scopes must EXACTLY match what's configured in your HubSpot app
# Based on HubSpot's install URL, the configured scopes are:
# - oauth (required)
# - crm.objects.custom.read
# - crm.objects.companies.read
# - crm.objects.deals.read
authorization_url = f'https://app.hubspot.com/oauth/authorize?client_id={CLIENT_ID}&redirect_uri={REDIRECT_URI}&scope=crm.objects.custom.read%20oauth%20crm.objects.companies.read%20crm.objects.deals.read'

async def authorize_hubspot(user_id, org_id):
    state_data = {
        'state': secrets.token_urlsafe(32),
        'user_id': user_id,
        'org_id': org_id
    }
    encoded_state = base64.urlsafe_b64encode(json.dumps(state_data).encode('utf-8')).decode('utf-8')
    
    await add_key_value_redis(f'hubspot_state:{org_id}:{user_id}', json.dumps(state_data), expire=600)
    
    auth_url = f'{authorization_url}&state={encoded_state}'
    return auth_url

async def oauth2callback_hubspot(request: Request):
    if request.query_params.get('error'):
        raise HTTPException(status_code=400, detail=request.query_params.get('error_description'))
    
    code = request.query_params.get('code')
    encoded_state = request.query_params.get('state')
    
    if not encoded_state:
        raise HTTPException(status_code=400, detail='State parameter missing.')
    
    state_data = json.loads(base64.urlsafe_b64decode(encoded_state).decode('utf-8'))
    original_state = state_data.get('state')
    user_id = state_data.get('user_id')
    org_id = state_data.get('org_id')
    
    saved_state = await get_value_redis(f'hubspot_state:{org_id}:{user_id}')
    
    if not saved_state or original_state != json.loads(saved_state).get('state'):
        raise HTTPException(status_code=400, detail='State does not match.')
    
    async with httpx.AsyncClient() as client:
        response, _ = await asyncio.gather(
            client.post(
                'https://api.hubapi.com/oauth/v1/token',
                data={
                    'grant_type': 'authorization_code',
                    'client_id': CLIENT_ID,
                    'client_secret': CLIENT_SECRET,
                    'redirect_uri': REDIRECT_URI,
                    'code': code,
                },
                headers={
                    'Content-Type': 'application/x-www-form-urlencoded',
                }
            ),
            delete_key_redis(f'hubspot_state:{org_id}:{user_id}'),
        )
    
    if response.status_code != 200:
        raise HTTPException(status_code=400, detail=f'OAuth token exchange failed: {response.text}')
    
    await add_key_value_redis(f'hubspot_credentials:{org_id}:{user_id}', json.dumps(response.json()), expire=600)
    
    close_window_script = """
    <html>
        <script>
            window.close();
        </script>
    </html>
    """
    return HTMLResponse(content=close_window_script)

async def get_hubspot_credentials(user_id, org_id):
    credentials = await get_value_redis(f'hubspot_credentials:{org_id}:{user_id}')
    if not credentials:
        raise HTTPException(status_code=400, detail='No credentials found.')
    credentials = json.loads(credentials)
    await delete_key_redis(f'hubspot_credentials:{org_id}:{user_id}')
    
    return credentials

def create_integration_item_metadata_object(
    response_json: dict, item_type: str, parent_id=None, parent_name=None
) -> IntegrationItem:
    """Creates an IntegrationItem from HubSpot API response"""
    # HubSpot API returns objects with properties nested in a 'properties' field
    properties = response_json.get('properties', {})
    
    # Try to extract name from various possible fields
    name = (
        properties.get('name') or 
        properties.get('firstname') or 
        properties.get('company') or 
        properties.get('dealname') or 
        properties.get('subject') or
        response_json.get('name') or 
        response_json.get('label') or 
        response_json.get('title') or 
        f'{item_type} {response_json.get("id", "")}'
    )
    
    # Extract timestamps if available
    created_at = properties.get('createdate') or response_json.get('createdAt')
    updated_at = properties.get('hs_lastmodifieddate') or properties.get('updatedAt') or response_json.get('updatedAt')
    
    integration_item_metadata = IntegrationItem(
        id=response_json.get('id', None),
        name=name,
        type=item_type,
        parent_id=parent_id,
        parent_path_or_name=parent_name,
        creation_time=created_at,
        last_modified_time=updated_at,
    )
    
    return integration_item_metadata

async def get_items_hubspot(credentials) -> list[IntegrationItem]:
    """Fetches HubSpot items (contacts, companies, deals, tickets) and returns IntegrationItem objects"""
    credentials = json.loads(credentials)
    access_token = credentials.get('access_token')
    
    if not access_token:
        raise HTTPException(status_code=400, detail='No access token found in credentials.')
    
    list_of_integration_item_metadata = []
    headers = {
        'Authorization': f'Bearer {access_token}',
        'Content-Type': 'application/json'
    }
    
    # Fetch Contacts
    # Note: This requires crm.objects.contacts.read scope
    # If you get 403 errors, add crm.objects.contacts.read to your HubSpot app scopes
    try:
        contacts_response = requests.get(
            'https://api.hubapi.com/crm/v3/objects/contacts',
            headers=headers,
            params={'limit': 100, 'properties': 'firstname,lastname,email,createdate,hs_lastmodifieddate'}
        )
        if contacts_response.status_code == 200:
            contacts_data = contacts_response.json()
            for contact in contacts_data.get('results', []):
                # Combine firstname and lastname for contact name
                props = contact.get('properties', {})
                if props.get('firstname') or props.get('lastname'):
                    contact['properties'] = props
                    contact['properties']['name'] = f"{props.get('firstname', '')} {props.get('lastname', '')}".strip() or props.get('email', 'Unknown Contact')
                list_of_integration_item_metadata.append(
                    create_integration_item_metadata_object(contact, 'Contact')
                )
        elif contacts_response.status_code == 403:
            print('Warning: Cannot fetch contacts - crm.objects.contacts.read scope not enabled')
    except Exception as e:
        print(f'Error fetching contacts: {e}')
    
    # Fetch Companies
    try:
        companies_response = requests.get(
            'https://api.hubapi.com/crm/v3/objects/companies',
            headers=headers,
            params={'limit': 100, 'properties': 'name,createdate,hs_lastmodifieddate'}
        )
        if companies_response.status_code == 200:
            companies_data = companies_response.json()
            for company in companies_data.get('results', []):
                list_of_integration_item_metadata.append(
                    create_integration_item_metadata_object(company, 'Company')
                )
    except Exception as e:
        print(f'Error fetching companies: {e}')
    
    # Fetch Deals
    try:
        deals_response = requests.get(
            'https://api.hubapi.com/crm/v3/objects/deals',
            headers=headers,
            params={'limit': 100, 'properties': 'dealname,dealstage,amount,createdate,hs_lastmodifieddate'}
        )
        if deals_response.status_code == 200:
            deals_data = deals_response.json()
            for deal in deals_data.get('results', []):
                list_of_integration_item_metadata.append(
                    create_integration_item_metadata_object(deal, 'Deal')
                )
    except Exception as e:
        print(f'Error fetching deals: {e}')
    
    # Fetch Tickets (commented out - tickets.read scope not available in this HubSpot app)
    # If you need tickets, enable crm.objects.tickets.read scope in your HubSpot app
    # try:
    #     tickets_response = requests.get(
    #         'https://api.hubapi.com/crm/v3/objects/tickets',
    #         headers=headers,
    #         params={'limit': 100, 'properties': 'subject,content,createdate,hs_lastmodifieddate'}
    #     )
    #     if tickets_response.status_code == 200:
    #         tickets_data = tickets_response.json()
    #         for ticket in tickets_data.get('results', []):
    #             list_of_integration_item_metadata.append(
    #                 create_integration_item_metadata_object(ticket, 'Ticket')
    #             )
    # except Exception as e:
    #     print(f'Error fetching tickets: {e}')
    
    print(f'list_of_integration_item_metadata: {list_of_integration_item_metadata}')
    return list_of_integration_item_metadata