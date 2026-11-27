import { api } from '../../shared/api/client';
import { ShiftOrder } from './types';

export const fetchOrders = () => api<ShiftOrder[]>('/v1/orders');
export const releaseOrder = (id: string) => api<ShiftOrder>(`/v1/orders/${id}/release`, { method: 'POST' });
