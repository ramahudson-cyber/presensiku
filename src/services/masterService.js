import { supabase } from '../lib/supabase';

export const MasterService = {
  // Fetch
  getPositions: async () => await supabase.from('positions').select('*').order('name'),
  getRoles: async () => await supabase.from('roles').select('*').order('name'),
  getStatuses: async () => await supabase.from('employment_statuses').select('*').order('name'),

  // CRUD Jabatan — organization_id dari instansi pembuat (RLS membatasi aksesnya)
  addPosition: async (name, organizationId) => await supabase.from('positions').insert({ name, organization_id: organizationId }),
  updatePosition: async (id, name) => await supabase.from('positions').update({ name }).eq('id', id),
  deletePosition: async (id) => await supabase.from('positions').delete().eq('id', id),

  // CRUD Role
  addRole: async (name) => await supabase.from('roles').insert({ name }),
  updateRole: async (id, name) => await supabase.from('roles').update({ name }).eq('id', id),
  deleteRole: async (id) => await supabase.from('roles').delete().eq('id', id),

  // CRUD Status — organization_id dari instansi pembuat
  addStatus: async (name, organizationId) => await supabase.from('employment_statuses').insert({ name, organization_id: organizationId }),
  updateStatus: async (id, name) => await supabase.from('employment_statuses').update({ name }).eq('id', id),
  deleteStatus: async (id) => await supabase.from('employment_statuses').delete().eq('id', id),
};
