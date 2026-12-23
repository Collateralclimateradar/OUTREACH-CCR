export type EmailStatus = "unverified" | "verified" | "risky" | "invalid";

/** One shape for a person, whichever provider found them. */
export type PersonRecord = {
  provider: "apollo" | "snov";
  externalId: string;
  firstName: string;
  lastName: string;
  /** True when the provider masks the surname until the contact is enriched. */
  lastNameHidden: boolean;
  jobTitle: string;
  department: string;
  seniority: string;
  country: string;
  linkedinUrl: string;
  email: string | null;
  emailStatus: EmailStatus;
  hasEmail: boolean | null;
  hasPhone: boolean | null;
  phone: string;
  institution: { name: string; domain: string; website: string; country: string };
};

export type CompanyRecord = {
  provider: "apollo";
  externalId: string;
  name: string;
  domain: string;
  website: string;
  country: string;
  headquarters: string;
  phone: string;
};

export type PeopleSearch = {
  titles: string[];
  seniorities: string[];
  department?: string;
  country?: string;
  institution?: string;
  domain?: string;
  emailStatus?: string;
  page: number;
};

export type SearchResult<T> = { results: T[]; total: number | null; page: number; hasMore: boolean; notices: string[]; pending?: string };
