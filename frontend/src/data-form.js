import { useState } from 'react';
import {
    Box,
    TextField,
    Button,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Paper,
    Typography,
    Chip,
    Tabs,
    Tab,
} from '@mui/material';
import axios from 'axios';

const endpointMapping = {
    'Notion': 'notion',
    'Airtable': 'airtable',
    'HubSpot': 'hubspot',
};

export const DataForm = ({ integrationType, credentials }) => {
    const [loadedData, setLoadedData] = useState(null);
    const [viewMode, setViewMode] = useState('table'); // 'table' or 'json'
    const [selectedTab, setSelectedTab] = useState(0);
    const endpoint = endpointMapping[integrationType];

    const handleLoad = async () => {
        try {
            const formData = new FormData();
            formData.append('credentials', JSON.stringify(credentials));
            const response = await axios.post(`http://localhost:8000/integrations/${endpoint}/load`, formData);
            const data = response.data;
            setLoadedData(data);
        } catch (e) {
            alert(e?.response?.data?.detail);
        }
    }

    // Group data by type
    const groupedData = loadedData ? loadedData.reduce((acc, item) => {
        const type = item.type || 'Unknown';
        if (!acc[type]) {
            acc[type] = [];
        }
        acc[type].push(item);
        return acc;
    }, {}) : {};

    const formatDate = (dateString) => {
        if (!dateString) return 'N/A';
        try {
            const date = new Date(dateString);
            return date.toLocaleString();
        } catch {
            return dateString;
        }
    };

    const getTypeColor = (type) => {
        const colors = {
            'Company': 'primary',
            'Deal': 'success',
            'Contact': 'info',
            'Ticket': 'warning',
            'Page': 'secondary',
            'Database': 'error',
        };
        return colors[type] || 'default';
    };

    return (
        <Box display='flex' justifyContent='center' alignItems='center' flexDirection='column' width='100%' sx={{ mt: 2 }}>
            <Box display='flex' flexDirection='column' width='100%' maxWidth='1200px'>
                <Box display='flex' gap={2} sx={{ mb: 2 }}>
                    <Button
                        onClick={handleLoad}
                        variant='contained'
                        disabled={!credentials}
                    >
                        Load Data
                    </Button>
                    <Button
                        onClick={() => {
                            setLoadedData(null);
                            setSelectedTab(0);
                        }}
                        variant='outlined'
                        disabled={!loadedData}
                    >
                        Clear Data
                    </Button>
                    {loadedData && (
                        <Box display='flex' alignItems='center' gap={1} sx={{ ml: 'auto' }}>
                            <Button
                                onClick={() => setViewMode('table')}
                                variant={viewMode === 'table' ? 'contained' : 'outlined'}
                                size='small'
                            >
                                Table View
                            </Button>
                            <Button
                                onClick={() => setViewMode('json')}
                                variant={viewMode === 'json' ? 'contained' : 'outlined'}
                                size='small'
                            >
                                JSON View
                            </Button>
                        </Box>
                    )}
                </Box>

                {loadedData && (
                    <>
                        <Typography variant='h6' sx={{ mb: 2 }}>
                            {loadedData.length} item{loadedData.length !== 1 ? 's' : ''} loaded
                        </Typography>

                        {viewMode === 'table' ? (
                            <Box>
                                <Tabs value={selectedTab} onChange={(e, newValue) => setSelectedTab(newValue)} sx={{ mb: 2 }}>
                                    {Object.keys(groupedData).map((type, index) => (
                                        <Tab 
                                            key={type} 
                                            label={
                                                <Box display='flex' alignItems='center' gap={1}>
                                                    {type}
                                                    <Chip 
                                                        label={groupedData[type].length} 
                                                        size='small' 
                                                        color={getTypeColor(type)}
                                                    />
                                                </Box>
                                            } 
                                        />
                                    ))}
                                </Tabs>

                                {Object.keys(groupedData).map((type, typeIndex) => (
                                    selectedTab === typeIndex && (
                                        <TableContainer component={Paper} key={type} sx={{ maxHeight: 600 }}>
                                            <Table stickyHeader>
                                                <TableHead>
                                                    <TableRow>
                                                        <TableCell><strong>Name</strong></TableCell>
                                                        <TableCell><strong>ID</strong></TableCell>
                                                        <TableCell><strong>Created</strong></TableCell>
                                                        <TableCell><strong>Last Modified</strong></TableCell>
                                                        <TableCell><strong>Parent</strong></TableCell>
                                                    </TableRow>
                                                </TableHead>
                                                <TableBody>
                                                    {groupedData[type].map((item, index) => (
                                                        <TableRow key={item.id || index} hover>
                                                            <TableCell>
                                                                <Box display='flex' alignItems='center' gap={1}>
                                                                    <Chip 
                                                                        label={item.type} 
                                                                        size='small' 
                                                                        color={getTypeColor(item.type)}
                                                                    />
                                                                    <Typography variant='body2' fontWeight='medium'>
                                                                        {item.name || 'Unnamed'}
                                                                    </Typography>
                                                                </Box>
                                                            </TableCell>
                                                            <TableCell>
                                                                <Typography variant='body2' sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }}>
                                                                    {item.id || 'N/A'}
                                                                </Typography>
                                                            </TableCell>
                                                            <TableCell>{formatDate(item.creation_time)}</TableCell>
                                                            <TableCell>{formatDate(item.last_modified_time)}</TableCell>
                                                            <TableCell>{item.parent_path_or_name || item.parent_id || 'N/A'}</TableCell>
                                                        </TableRow>
                                                    ))}
                                                </TableBody>
                                            </Table>
                                        </TableContainer>
                                    )
                                ))}
                            </Box>
                        ) : (
                            <TextField
                                label="JSON Data"
                                value={JSON.stringify(loadedData, null, 2)}
                                sx={{ mt: 2 }}
                                InputLabelProps={{ shrink: true }}
                                disabled
                                multiline
                                fullWidth
                                minRows={10}
                                maxRows={20}
                            />
                        )}
                    </>
                )}

                {!loadedData && (
                    <Box 
                        display='flex' 
                        justifyContent='center' 
                        alignItems='center' 
                        sx={{ 
                            mt: 4, 
                            p: 4, 
                            border: '2px dashed #ccc', 
                            borderRadius: 2,
                            minHeight: 200
                        }}
                    >
                        <Typography variant='body1' color='text.secondary'>
                            Click "Load Data" to fetch items from {integrationType}
                        </Typography>
                    </Box>
                )}
            </Box>
        </Box>
    );
}
