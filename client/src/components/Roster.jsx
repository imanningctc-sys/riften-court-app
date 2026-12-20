import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { isAdmin } from '../roles.js';
import { CustomSections } from './CustomSections.jsx';

const emptyTier = { numeral: '', title: '', subtitle: '', description: '', is_guard_tier: false };
const emptyPosition = { title: '', holders: '', description: '', status: 'filled', tier_id: '' };

function statusBadge(status) {
  if (status === 'vacant') return <span className="badge vacant">Vacant</span>;
  if (status === 'tbd') return <span className="badge vacant">TBD</span>;
  return null;
}

export function Roster({ user }) {
  const admin = isAdmin(user.role);
  const [data, setData] = useState(null);
  const [editMode, setEditMode] = useState(false);
  const [guardOpen, setGuardOpen] = useState(false);
  const [tierForm, setTierForm] = useState(null);
  const [positionForm, setPositionForm] = useState(null);
  const [personForm, setPersonForm] = useState(null);
  const [error, setError] = useState('');
  const formRef = useRef(null);

  useEffect(() => {
    if (tierForm || positionForm || personForm) {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [tierForm, positionForm, personForm]);

  async function load() {
    setData(await api.get('/api/roster'));
  }
  useEffect(() => { load().catch((err) => setError(err.message)); }, []);

  if (!data && error) return <div className="error">{error}</div>;
  if (!data) return <p>Unrolling the court roll…</p>;

  const courtTiers = data.tiers.filter((tier) => !tier.is_guard_tier);
  const guardTiers = data.tiers.filter((tier) => tier.is_guard_tier);

  async function run(action) {
    setError('');
    try {
      await action();
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  function renderPosition(tier, position, index, total) {
    const editing = admin && editMode;
    return (
      <div className="roster-office" key={position.id}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row">
            <strong>{position.title}</strong>
            {statusBadge(position.status)}
          </div>
          {editing && (
            <div className="row">
              <button className="secondary" disabled={index === 0} onClick={() => run(() => api.post(`/api/roster/positions/${position.id}/reorder`, { direction: 'up' }))}>Up</button>
              <button className="secondary" disabled={index === total - 1} onClick={() => run(() => api.post(`/api/roster/positions/${position.id}/reorder`, { direction: 'down' }))}>Down</button>
              <button className="secondary" onClick={() => setPositionForm({ ...position })}>Edit</button>
              <button className="danger" onClick={() => { if (confirm(`Remove ${position.title} from the court roll?`)) run(() => api.del(`/api/roster/positions/${position.id}`)); }}>Delete</button>
            </div>
          )}
        </div>
        <div className="roster-holders">{position.holders || '—'}</div>
        {position.description ? <div className="muted roster-note">{position.description}</div> : null}
        {position.people?.some((person) => person.medals?.length) ? (
          <div className="muted">
            {position.people.filter((person) => person.medals?.length).map((person) => (
              <div key={person.id || person.name}>
                {person.name}: {person.medals.map((medal) => medal.medal_name).join(', ')}
                {editing && person.id ? <button className="secondary" style={{ marginLeft: 8 }} onClick={() => setPersonForm({ ...person })}>Edit profile</button> : null}
              </div>
            ))}
          </div>
        ) : editing ? (
          position.people?.filter((person) => person.id).map((person) => (
            <button key={person.id} className="secondary" onClick={() => setPersonForm({ ...person })}>Edit {person.name}</button>
          ))
        ) : null}
      </div>
    );
  }

  function renderTier(tier, index, total) {
    const editing = admin && editMode;
    return (
      <section className="panel roster-tier" key={tier.id}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h2>{tier.numeral}. {tier.title}</h2>
            {tier.subtitle ? <p className="roster-subtitle">{tier.subtitle}</p> : null}
            {tier.description && tier.description !== tier.subtitle ? <p className="muted">{tier.description}</p> : null}
          </div>
          {editing && (
            <div className="row">
              <button className="secondary" disabled={index === 0} onClick={() => run(() => api.post(`/api/roster/tiers/${tier.id}/reorder`, { direction: 'up' }))}>Up</button>
              <button className="secondary" disabled={index === total - 1} onClick={() => run(() => api.post(`/api/roster/tiers/${tier.id}/reorder`, { direction: 'down' }))}>Down</button>
              <button className="secondary" onClick={() => setTierForm({ ...tier, is_guard_tier: !!tier.is_guard_tier })}>Edit tier</button>
              <button className="secondary" onClick={() => setPositionForm({ ...emptyPosition, tier_id: tier.id })}>Add position</button>
              <button className="danger" onClick={() => {
                const reassign = data.tiers.find((other) => other.id !== tier.id);
                const remove = confirm(`Delete ${tier.numeral}. ${tier.title}? Contained positions will be ${reassign ? `moved to ${reassign.numeral}. ${reassign.title}` : 'removed'}.`);
                if (!remove) return;
                const query = reassign ? `?reassign_to_tier_id=${reassign.id}` : '?remove_positions=1';
                run(() => api.del(`/api/roster/tiers/${tier.id}${query}`));
              }}>Delete tier</button>
            </div>
          )}
        </div>
        {tier.positions.map((position, posIndex) => renderPosition(tier, position, posIndex, tier.positions.length))}
        {!tier.positions.length && <p className="muted">No offices are entered in this tier.</p>}
      </section>
    );
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>Court Roster & Ranking</h1>
          <p className="muted">The Court of the Rift, entered as it currently stands.</p>
        </div>
        {admin && (
          <button className={editMode ? '' : 'secondary'} onClick={() => setEditMode((value) => !value)}>
            {editMode ? 'Done customizing' : 'Customize Court'}
          </button>
        )}
      </div>
      {error && <div className="error">{error}</div>}
      <div ref={formRef}>
      {tierForm && (
        <form className="panel stack" onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            if (tierForm.id) await api.put(`/api/roster/tiers/${tierForm.id}`, tierForm);
            else await api.post('/api/roster/tiers', tierForm);
            setTierForm(null);
          });
        }}>
          <h2>{tierForm.id ? 'Edit tier' : 'New court tier'}</h2>
          <div className="grid cards">
            <label>Numeral<input value={tierForm.numeral} onChange={(e) => setTierForm({ ...tierForm, numeral: e.target.value })} /></label>
            <label>Title<input value={tierForm.title} onChange={(e) => setTierForm({ ...tierForm, title: e.target.value })} /></label>
          </div>
          <label>Subtitle / description<input value={tierForm.subtitle} onChange={(e) => setTierForm({ ...tierForm, subtitle: e.target.value, description: e.target.value })} /></label>
          <label className="row"><input type="checkbox" checked={!!tierForm.is_guard_tier} onChange={(e) => setTierForm({ ...tierForm, is_guard_tier: e.target.checked })} /> Guard Ranks directory</label>
          <div className="row">
            <button type="submit">Save tier</button>
            <button type="button" className="secondary" onClick={() => setTierForm(null)}>Cancel</button>
          </div>
        </form>
      )}

      {positionForm && (
        <form className="panel stack" onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            if (positionForm.id) await api.put(`/api/roster/positions/${positionForm.id}`, positionForm);
            else await api.post('/api/roster/positions', positionForm);
            setPositionForm(null);
          });
        }}>
          <h2>{positionForm.id ? 'Edit position' : 'New position'}</h2>
          <div className="grid cards">
            <label>Title<input value={positionForm.title} onChange={(e) => setPositionForm({ ...positionForm, title: e.target.value })} /></label>
            <label>Holders<input value={positionForm.holders} onChange={(e) => setPositionForm({ ...positionForm, holders: e.target.value })} placeholder="Name, or TBD / still to be named" /></label>
            <label>Status
              <select value={positionForm.status} onChange={(e) => setPositionForm({ ...positionForm, status: e.target.value })}>
                <option value="filled">Filled</option>
                <option value="vacant">Vacant</option>
                <option value="tbd">TBD</option>
              </select>
            </label>
            <label>Tier
              <select value={positionForm.tier_id} onChange={(e) => setPositionForm({ ...positionForm, tier_id: Number(e.target.value) })}>
                {data.tiers.map((tier) => <option key={tier.id} value={tier.id}>{tier.numeral}. {tier.title}</option>)}
              </select>
            </label>
          </div>
          <label>Description / duties<textarea value={positionForm.description} onChange={(e) => setPositionForm({ ...positionForm, description: e.target.value })} /></label>
          <div className="row">
            <button type="submit">Save position</button>
            <button type="button" className="secondary" onClick={() => setPositionForm(null)}>Cancel</button>
          </div>
        </form>
      )}

      {personForm && (
        <form className="panel stack" onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api.put(`/api/people/${personForm.id}`, personForm);
            setPersonForm(null);
          });
        }}>
          <h2>Edit {personForm.name}</h2>
          <label>Name<input value={personForm.name} onChange={(e) => setPersonForm({ ...personForm, name: e.target.value })} /></label>
          <label>Notes<textarea value={personForm.notes || ''} onChange={(e) => setPersonForm({ ...personForm, notes: e.target.value })} /></label>
          <div className="row">
            <button type="submit">Save profile</button>
            <button type="button" className="secondary" onClick={() => setPersonForm(null)}>Cancel</button>
          </div>
        </form>
      )}
      </div>
      {courtTiers.map((tier, index) => renderTier(tier, index, courtTiers.length))}
      {admin && editMode && (
        <button onClick={() => setTierForm({ ...emptyTier, numeral: String(data.tiers.length + 1) })}>Add court tier</button>
      )}

      <CustomSections sections={data.custom_sections} empty="" />

      <section className="panel">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <h2>Guard Ranks</h2>
            <p className="muted">Charter ranks and command appointments of the Riften Guard.</p>
          </div>
          <button className="secondary" onClick={() => setGuardOpen((value) => !value)}>{guardOpen || (admin && editMode) ? 'Hide Guard Ranks' : 'Show Guard Ranks'}</button>
        </div>
        {(guardOpen || (admin && editMode)) && guardTiers.map((tier, index) => renderTier(tier, index, guardTiers.length))}
        {(guardOpen || (admin && editMode)) && !guardTiers.length && <p className="muted">No Guard Rank directory is currently entered.</p>}
      </section>

    </div>
  );
}
