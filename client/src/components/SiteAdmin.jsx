import { useEffect, useState } from 'react';
import { api } from '../api.js';

const emptySection = { title: '', body: '', placement: 'dashboard', visibility: 'public' };

export function SiteAdmin() {
  const [settings, setSettings] = useState(null);
  const [sections, setSections] = useState([]);
  const [form, setForm] = useState(emptySection);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');

  async function load() {
    const data = await api.get('/api/site-settings');
    setSettings(data.settings);
    setSections(data.sections);
  }
  useEffect(() => { load().catch((err) => setMessage(err.message)); }, []);
  if (!settings) return <p>Opening the chancery seals…</p>;

  const set = (key, value) => setSettings((current) => ({ ...current, [key]: value }));

  return (
    <div className="stack">
      <h2>Chancery identity</h2>
      {message && <div className="muted">{message}</div>}
      <form className="panel stack" onSubmit={async (e) => {
        e.preventDefault();
        const data = await api.put('/api/site-settings', settings);
        setSettings(data.settings);
        setMessage('Chancery identity saved.');
      }}>
        <div className="grid cards">
          <label>Site title<input value={settings.site_title || ''} onChange={(e) => set('site_title', e.target.value)} /></label>
          <label>Subtitle<input value={settings.site_subtitle || ''} onChange={(e) => set('site_subtitle', e.target.value)} /></label>
          <label>Motto / header note<input value={settings.motto || ''} onChange={(e) => set('motto', e.target.value)} /></label>
          <label>Dashboard heading<input value={settings.dashboard_heading || ''} onChange={(e) => set('dashboard_heading', e.target.value)} /></label>
        </div>
        <label>Header note<input value={settings.header_note || ''} onChange={(e) => set('header_note', e.target.value)} /></label>
        <label>Welcome notice<textarea value={settings.welcome_notice || ''} onChange={(e) => set('welcome_notice', e.target.value)} /></label>
        <button type="submit">Save chancery identity</button>
      </form>

      <form className="panel stack" onSubmit={async (e) => {
        e.preventDefault();
        if (editing) await api.put(`/api/custom-sections/${editing.id}`, { ...editing, ...form });
        else await api.post('/api/custom-sections', form);
        setForm(emptySection);
        setEditing(null);
        load();
      }}>
        <h3>{editing ? 'Edit custom section' : 'Add custom page, notice, or roster note'}</h3>
        <div className="grid cards">
          <label>Title<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></label>
          <label>Placement
            <select value={form.placement} onChange={(e) => setForm({ ...form, placement: e.target.value })}>
              <option value="dashboard">Dashboard</option>
              <option value="roster">Court Roster</option>
            </select>
          </label>
        </div>
        <label>Body<textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></label>
        <div className="row">
          <button type="submit">{editing ? 'Save section' : 'Add section'}</button>
          {editing && <button type="button" className="secondary" onClick={() => { setEditing(null); setForm(emptySection); }}>Cancel</button>}
        </div>
      </form>

      <div className="panel stack">
        <h3>Custom sections</h3>
        {sections.map((section, index) => (
          <div key={section.id} className="row" style={{ justifyContent: 'space-between' }}>
            <div>
              <strong>{section.title}</strong>
              <div className="muted">{section.placement}</div>
            </div>
            <div className="row">
              <button className="secondary" disabled={index === 0} onClick={async () => { await api.post(`/api/custom-sections/${section.id}/reorder`, { direction: 'up' }); load(); }}>Up</button>
              <button className="secondary" disabled={index === sections.length - 1} onClick={async () => { await api.post(`/api/custom-sections/${section.id}/reorder`, { direction: 'down' }); load(); }}>Down</button>
              <button className="secondary" onClick={() => { setEditing(section); setForm({ title: section.title, body: section.body, placement: section.placement, visibility: section.visibility }); }}>Edit</button>
              <button className="danger" onClick={async () => { if (confirm(`Delete ${section.title}?`)) { await api.del(`/api/custom-sections/${section.id}`); load(); } }}>Delete</button>
            </div>
          </div>
        ))}
        {!sections.length && <p className="muted">No custom sections have been added.</p>}
      </div>
    </div>
  );
}
