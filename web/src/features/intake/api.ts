import { api } from '../../shared/api/client';
import { ReviewItem } from './types';

export const fetchQueue = () => api<ReviewItem[]>('/v1/intake/review');

export interface Correction {
  site?: string;
  role?: string;
  headcount?: number;
  start?: string;
  end?: string;
}

export const confirmItem = (id: string, c: Correction) =>
  api<ReviewItem>(`/v1/intake/review/${encodeURIComponent(id)}/confirm`, { method: 'POST', body: c });
export const dismissItem = (id: string) => api<ReviewItem>(`/v1/intake/review/${encodeURIComponent(id)}/dismiss`, { method: 'POST' });
