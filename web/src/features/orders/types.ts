export type Source = 'portal' | 'email' | 'vms:beeline' | 'vms:fieldglass' | 'sftp:csv';
export type Status = 'OPEN' | 'ON_HOLD' | 'CANCELLED' | 'COMPLETED';

export interface Amendment {
  at: number;
  version: number;
  change: Record<string, unknown>;
  feeCents: number;
  origin: string;
}

export interface ShiftOrder {
  id: string;
  customerId: string;
  site: string;
  role: string;
  start: number;
  end: number;
  headcount: number;
  source: Source;
  externalRef: string | null;
  externalVersion: number;
  rateCents: number;
  status: Status;
  holdReason: string | null;
  lateCancelFeeCents: number;
  amendments: Amendment[];
}

export const ROLE_LABEL: Record<string, string> = {
  picker: 'Pickers',
  packer: 'Packers',
  forklift: 'Forklift drivers',
  server: 'Servers',
  kitchen: 'Kitchen help',
  cashier: 'Cashiers',
  merchandiser: 'Merchandisers',
  event: 'Event staff',
};

export const SOURCE_LABEL: Record<Source, string> = {
  portal: 'Portal',
  email: 'Email',
  'vms:beeline': 'Beeline',
  'vms:fieldglass': 'Fieldglass',
  'sftp:csv': 'SFTP file',
};
