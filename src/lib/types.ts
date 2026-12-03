export type Person = {
  id: string;
  firstName: string;
  fatherName: string;
  lastName: string;
  createdAt: string;
};

export type PersonInput = Pick<Person, 'firstName' | 'fatherName' | 'lastName'>;

// annual = the yearly fee (one per person per season), payment = anything extra
export type TicketKind = 'annual' | 'payment';
export type TicketStatus = 'paid' | 'unpaid';

export type Ticket = {
  id: string;
  number: number;
  personId: string;
  kind: TicketKind;
  season: number;
  amount: number;
  due?: number;
  reasons: string[];
  status: TicketStatus;
  note?: string;
  createdAt: string;
  paidAt?: string;
};

export type SeasonRecord = {
  year: number;
  month: number;
  startedAt: string;
};

export type PaperWidth = 58 | 80;

export type Settings = {
  adminName: string;
  organization: string;
  goal: number;
  annualFee: number;
  seasonStartMonth: number;
  seasonStartYear: number;
  reasons: string[];
  expenseCategories: string[];
  paperWidth: PaperWidth;
};

export type ExpenseSource = 'manual' | 'scan' | 'assistant';

export type Expense = {
  id: string;
  season: number;
  amount: number;
  category: string;
  vendor: string;
  note?: string;
  spentAt: string;
  photo?: string;
  source: ExpenseSource;
  createdAt: string;
};

export type ExpenseInput = Pick<Expense, 'amount' | 'category' | 'vendor' | 'spentAt'> &
  Partial<Pick<Expense, 'note' | 'photo' | 'source'>>;
