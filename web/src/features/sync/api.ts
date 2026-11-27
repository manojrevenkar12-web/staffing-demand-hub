import { api } from '../../shared/api/client';
import { SyncHealth } from './types';

export const fetchHealth = () => api<SyncHealth>('/v1/integrations/health');
