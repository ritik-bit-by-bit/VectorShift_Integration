// hubspot.js

import { useState, useEffect, useRef } from 'react';
import {
    Box,
    Button,
    CircularProgress
} from '@mui/material';
import axios from 'axios';

export const HubSpotIntegration = ({ user, org, integrationParams, setIntegrationParams }) => {
    const [isConnected, setIsConnected] = useState(false);
    const [isConnecting, setIsConnecting] = useState(false);
    const pollTimerRef = useRef(null);

    // Function to open OAuth in a new window
    const handleConnectClick = async () => {
        try {
            setIsConnecting(true);
            const formData = new FormData();
            formData.append('user_id', user);
            formData.append('org_id', org);
            const response = await axios.post(`http://localhost:8000/integrations/hubspot/authorize`, formData);
            const authURL = response?.data;

            const newWindow = window.open(authURL, 'HubSpot Authorization', 'width=600, height=600');

            // Polling for the window to close or credentials to be available
            // HubSpot has COOP policy that blocks window.closed, so we use a hybrid approach
            let pollCount = 0;
            const maxPolls = 300; // 60 seconds max (300 * 200ms)
            
            pollTimerRef.current = window.setInterval(async () => {
                pollCount++;
                
                // Try to check if window is closed (may fail due to COOP)
                let windowClosed = false;
                try {
                    windowClosed = newWindow?.closed === true;
                } catch (e) {
                    // COOP policy blocks access, ignore the error
                    // We'll fall back to credential polling
                }
                
                // If window is closed (and we could check), handle it
                if (windowClosed) {
                    if (pollTimerRef.current) {
                        window.clearInterval(pollTimerRef.current);
                        pollTimerRef.current = null;
                    }
                    handleWindowClosed();
                    return;
                }
                
                // Fallback: Poll for credentials every 2 seconds (every 10th poll)
                // This works even when COOP blocks window.closed
                if (pollCount % 10 === 0) {
                    const credentialsFound = await checkForCredentials();
                    if (credentialsFound && pollTimerRef.current) {
                        window.clearInterval(pollTimerRef.current);
                        pollTimerRef.current = null;
                        return;
                    }
                }
                
                // Timeout after max polls
                if (pollCount >= maxPolls) {
                    if (pollTimerRef.current) {
                        window.clearInterval(pollTimerRef.current);
                        pollTimerRef.current = null;
                    }
                    setIsConnecting(false);
                    alert('OAuth authorization timed out. Please try again.');
                }
            }, 200);
        } catch (e) {
            setIsConnecting(false);
            alert(e?.response?.data?.detail);
        }
    }
    
    // Function to poll for credentials (used as fallback when window.closed is blocked)
    const checkForCredentials = async () => {
        try {
            const formData = new FormData();
            formData.append('user_id', user);
            formData.append('org_id', org);
            const response = await axios.post(`http://localhost:8000/integrations/hubspot/credentials`, formData);
            const credentials = response.data;
            if (credentials && credentials.access_token) {
                setIsConnecting(false);
                setIsConnected(true);
                setIntegrationParams(prev => ({ ...prev, credentials: credentials, type: 'HubSpot' }));
                return true;
            }
        } catch (e) {
            // Credentials not ready yet, this is expected
            // Only show error if it's not a "not found" type error
            if (e?.response?.status !== 400 || !e?.response?.data?.detail?.includes('No credentials')) {
                // Other errors might be worth logging, but don't alert user during polling
            }
        }
        return false;
    }

    // Function to handle logic when the OAuth window closes
    const handleWindowClosed = async () => {
        try {
            const formData = new FormData();
            formData.append('user_id', user);
            formData.append('org_id', org);
            const response = await axios.post(`http://localhost:8000/integrations/hubspot/credentials`, formData);
            const credentials = response.data; 
            if (credentials) {
                setIsConnecting(false);
                setIsConnected(true);
                setIntegrationParams(prev => ({ ...prev, credentials: credentials, type: 'HubSpot' }));
            }
            setIsConnecting(false);
        } catch (e) {
            setIsConnecting(false);
            alert(e?.response?.data?.detail);
        }
    }

    useEffect(() => {
        setIsConnected(integrationParams?.credentials ? true : false);
        
        // Cleanup: clear polling timer on unmount
        return () => {
            if (pollTimerRef.current) {
                window.clearInterval(pollTimerRef.current);
                pollTimerRef.current = null;
            }
        };
    }, [integrationParams?.credentials]);

    return (
        <>
        <Box sx={{mt: 2}}>
            Parameters
            <Box display='flex' alignItems='center' justifyContent='center' sx={{mt: 2}}>
                <Button 
                    variant='contained' 
                    onClick={isConnected ? () => {} :handleConnectClick}
                    color={isConnected ? 'success' : 'primary'}
                    disabled={isConnecting}
                    style={{
                        pointerEvents: isConnected ? 'none' : 'auto',
                        cursor: isConnected ? 'default' : 'pointer',
                        opacity: isConnected ? 1 : undefined
                    }}
                >
                    {isConnected ? 'HubSpot Connected' : isConnecting ? <CircularProgress size={20} /> : 'Connect to HubSpot'}
                </Button>
            </Box>
        </Box>
      </>
    );
}

