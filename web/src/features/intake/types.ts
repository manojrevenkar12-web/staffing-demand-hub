export interface Draft {
  site: string | null;
  role: string;
  headcount: number | null;
  start: number | null;
  end: number | null;
  confidence: number;
  notes: string[];
  evidence: Record<string, string>;
}

export interface ReviewItem {
  id: string;
  customerId: string;
  text: string;
  draft: Draft;
  reasons: string[];
  receivedAt: number;
  status: 'open' | 'confirmed' | 'dismissed';
  orderId?: string;
}
