export const ROLES = ['jarl', 'head_steward', 'admin', 'steward', 'court_member', 'guard'];

export const ROLE_LABELS = {
  jarl: 'Jarl',
  head_steward: 'Head Steward',
  admin: 'Admin',
  steward: 'Steward',
  court_member: 'Court Member',
  guard: 'Guard / Viewer',
};

export function isAdmin(role) {
  return role === 'jarl' || role === 'head_steward' || role === 'admin';
}

export function isStewardPlus(role) {
  return isAdmin(role) || role === 'steward';
}

export function isCourtPlus(role) {
  return isStewardPlus(role) || role === 'court_member';
}

export function canSeeLetter(role, visibility) {
  if (visibility === 'public') return true;
  if (visibility === 'jarl_head') return isAdmin(role);
  if (visibility === 'high_court') return isStewardPlus(role);
  return isCourtPlus(role);
}

export function canSeeNotice(role, visibility) {
  if (visibility === 'public') return true;
  if (visibility === 'high_court') return isStewardPlus(role);
  if (visibility === 'jarl_head') return isAdmin(role);
  return isCourtPlus(role);
}

export function canSeeLaw(role, visibility, status) {
  if (role === 'guard') return visibility === 'public' && status === 'Active';
  if (visibility === 'jarl_head') return isAdmin(role);
  if (visibility === 'high_court') return isStewardPlus(role);
  return true;
}

export const PERMISSION_MATRIX = [
  { area: 'Users, invites, and roles', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: '—', court_member: '—', guard: '—' },
  { area: 'Laws, permissions, and oaths (edit)', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: 'View', court_member: 'View / search Lawbook', guard: 'Public Lawbook, Guard Codex' },
  { area: 'Holdings and rent ledger', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: 'Manage', court_member: 'View', guard: '—' },
  { area: 'Court roster and site customization', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: 'View', court_member: 'View', guard: 'Public roster' },
  { area: 'Wages and payroll', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: 'View', court_member: '—', guard: '—' },
  { area: 'Materials inventory', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: 'Manage', court_member: 'Deposit / withdraw', guard: '—' },
  { area: 'Trade deals', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: 'Manage', court_member: 'View', guard: '—' },
  { area: 'Letters and missives', jarl: 'All', head_steward: 'All', admin: 'All', steward: 'Upload / edit court letters', court_member: 'Upload; court-visible', guard: 'Public letters' },
  { area: 'Court notices', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: 'Post', court_member: 'View court notices', guard: 'Public notices' },
  { area: 'Audit log and CSV export', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: 'Export ledgers', court_member: '—', guard: '—' },
  { area: 'Treasury overview', jarl: 'Full', head_steward: 'Full', admin: 'Full', steward: 'View', court_member: 'Limited', guard: '—' },
];
