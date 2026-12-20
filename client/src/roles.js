export const ROLE_LABELS = {
  jarl: 'Jarl',
  head_steward: 'Head Steward',
  admin: 'Admin',
  steward: 'Steward',
  court_member: 'Court Member',
  guard: 'Guard / Viewer',
};

export const isAdmin = (role) => role === 'jarl' || role === 'head_steward' || role === 'admin';
export const isStewardPlus = (role) => isAdmin(role) || role === 'steward';
export const isCourtPlus = (role) => isStewardPlus(role) || role === 'court_member';
