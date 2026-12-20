import { useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, download } from './api.js';
import { ROLE_LABELS, isAdmin, isStewardPlus, isCourtPlus } from './roles.js';
import { Roster } from './components/Roster.jsx';
import { SiteAdmin } from './components/SiteAdmin.jsx';
import { CustomSections } from './components/CustomSections.jsx';

function useAuth() {
  const [user, setUser] = useState(undefined);
  useEffect(() => {
    api.get('/api/auth/me').then((d) => setUser(d.user)).catch(() => setUser(null));
  }, []);
  return { user, setUser };
}

function Field({ label, children }) {
  return <label>{label}{children}</label>;
}

function Empty({ children }) {
  return <p className="muted">{children}</p>;
}

function Login({ onLogin }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ username: '', password: '', code: '', display_name: '', character_name: '' });
  const [error, setError] = useState('');
  const [settings, setSettings] = useState({ site_title: 'Court of the Rift', motto: 'City of Oaths', header_note: 'Riften Hold Management' });
  useEffect(() => { api.get('/api/site').then((d) => setSettings(d.settings)).catch(() => {}); }, []);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  async function submit(e) {
    e.preventDefault();
    setError('');
    try {
      const data = mode === 'login'
        ? await api.post('/api/auth/login', form)
        : await api.post('/api/auth/register', form);
      onLogin(data.user);
    } catch (err) {
      setError(err.message);
    }
  }
  return (
    <div className="login-wrap">
      <form className="card login-card stack" onSubmit={submit}>
        <div className="seal">R</div>
        <h1>{settings.site_title || 'Court of the Rift'}</h1>
        <p className="muted" style={{ textAlign: 'center', marginTop: 0 }}>{settings.header_note || 'Riften Hold Management'} · {settings.motto || 'City of Oaths'}</p>
        {mode === 'register' && <Field label="Invite code"><input value={form.code} onChange={(e) => set('code', e.target.value)} /></Field>}
        <Field label="Username"><input value={form.username} onChange={(e) => set('username', e.target.value)} autoComplete="username" /></Field>
        <Field label="Password"><input type="password" value={form.password} onChange={(e) => set('password', e.target.value)} autoComplete="current-password" /></Field>
        {mode === 'register' && (
          <>
            <Field label="Display name"><input value={form.display_name} onChange={(e) => set('display_name', e.target.value)} /></Field>
            <Field label="Character name"><input value={form.character_name} onChange={(e) => set('character_name', e.target.value)} /></Field>
          </>
        )}
        {error && <div className="error">{error}</div>}
        <button type="submit">{mode === 'login' ? 'Enter the Chancery' : 'Swear and enter'}</button>
        <button type="button" className="secondary" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
          {mode === 'login' ? 'Have an invite code?' : 'Back to sign in'}
        </button>
      </form>
    </div>
  );
}

function Shell({ user, onLogout, children }) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState({ site_title: 'Court of the Rift', site_subtitle: 'Mistveil Chancery' });
  const location = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  useEffect(() => { api.get('/api/site').then((d) => setSettings(d.settings)).catch(() => {}); }, []);
  const links = [
    ['/', 'Dashboard'],
    isCourtPlus(user.role) && ['/holdings', 'Holdings & Rent'],
    ['/roster', 'Court Roster'],
    isStewardPlus(user.role) && ['/wages', 'Wages'],
    isCourtPlus(user.role) && ['/materials', 'Materials'],
    isCourtPlus(user.role) && ['/trade', 'Trade Deals'],
    ['/laws', 'Lawbook'],
    ['/guard', 'Guard Codex'],
    ['/honours', 'Honours & Medals'],
    ['/permissions', 'Permissions & Licenses'],
    ['/oaths', 'Sworn Oaths'],
    ['/letters', 'Letters'],
    ['/notices', 'Notices'],
    isAdmin(user.role) && ['/audit', 'Audit Log'],
    isAdmin(user.role) && ['/admin', 'Admin & Invites'],
    isAdmin(user.role) && ['/settings', 'Site Settings'],
    ['/account', 'Account'],
  ].filter(Boolean);
  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <p className="brand">{settings.site_title || 'Court of the Rift'}<small>{settings.site_subtitle || 'Mistveil Chancery'}</small></p>
        <nav className="nav">
          {links.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/'} onClick={() => setOpen(false)}>{label}</NavLink>
          ))}
          <button className="linkish" onClick={onLogout}>Leave the hall</button>
        </nav>
        <div className="who">{user.display_name}<br />{ROLE_LABELS[user.role]}</div>
      </aside>
      <main className="main">
        <div className="topbar">
          <button className="secondary menu-btn" onClick={() => setOpen((v) => !v)}>Menu</button>
        </div>
        {children}
      </main>
    </div>
  );
}

function Dashboard({ user }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/api/dashboard').then(setData).catch((e) => setError(e.message)); }, []);
  if (error) return <div className="error">{error}</div>;
  if (!data) return <p>Opening the ledger…</p>;
  return (
    <div className="stack">
      <h1>{data.settings?.dashboard_heading || 'Chancery Overview'}</h1>
      {data.settings?.welcome_notice ? <div className="panel notice"><strong>{data.settings.site_title || 'Court of the Rift'}</strong><p>{data.settings.welcome_notice}</p><div className="muted">{data.settings.motto}</div></div> : null}
      <CustomSections sections={data.custom_sections} empty="" />
      <div className="grid cards">
        <div className="card"><div className="muted">Holdings</div><div className="stat">{data.counts.holdings}</div></div>
        <div className="card"><div className="muted">Rent due / overdue</div><div className="stat">{data.counts.due} / {data.counts.overdue}</div></div>
        <div className="card"><div className="muted">Vacant</div><div className="stat">{data.counts.vacant}</div></div>
        <div className="card"><div className="muted">Lawbook sections</div><div className="stat">{data.counts.laws}</div></div>
      </div>
      {data.treasury && (
        <div className="panel">
          <h2>Treasury</h2>
          <p className="muted">Rent amounts are entered on each holding. The seeded ledger records status, and amounts remain blank until the chancery sets them.</p>
          <div className="grid cards">
            <div><div className="muted">Recurring rent</div><div className="stat">{data.treasury.recurring_rent}</div></div>
            <div><div className="muted">Rent collected</div><div className="stat">{data.treasury.rent_collected}</div></div>
            <div><div className="muted">Active trade gold</div><div className="stat">{data.treasury.trade_income}</div></div>
            <div><div className="muted">Monthly wages</div><div className="stat">{data.treasury.monthly_wages}</div></div>
            <div><div className="muted">Net</div><div className="stat">{data.treasury.net}</div></div>
          </div>
        </div>
      )}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        <div className="panel">
          <h2>Pinned notices</h2>
          {data.notices.filter((n) => n.pinned).map((n) => <div key={n.id} className="notice"><strong>{n.title}</strong><p>{n.body}</p></div>)}
          {!data.notices.some((n) => n.pinned) && <Empty>No pinned notices.</Empty>}
        </div>
        <div className="panel">
          <h2>Low stock</h2>
          {data.low_stock.length ? data.low_stock.map((m) => <div key={m.id}>{m.name}: {m.quantity} {m.unit}</div>) : <Empty>No low-stock alerts.</Empty>}
        </div>
        <div className="panel">
          <h2>Latest letters</h2>
          {data.letters.length ? data.letters.map((l) => <div key={l.id}>{l.title} <span className="muted">· {l.sender}</span></div>) : <Empty>No letters visible to your rank.</Empty>}
        </div>
        <div className="panel">
          <h2>Active trade</h2>
          {data.deals.length ? data.deals.map((d) => <div key={d.id}>{d.partner} · {d.status}</div>) : <Empty>No active deals.</Empty>}
        </div>
      </div>
      {isAdmin(user.role) && (
        <div className="panel">
          <h2>Recent activity</h2>
          {data.audit.map((a) => <div key={a.id} className="muted">{a.created_at.slice(0, 16).replace('T', ' ')} · {a.summary}</div>)}
        </div>
      )}
    </div>
  );
}

function Holdings({ user }) {
  const [rows, setRows] = useState([]);
  const [filters, setFilters] = useState({ hold: '', class: '', rent_status: '', q: '' });
  const [selected, setSelected] = useState(null);
  const [payments, setPayments] = useState([]);
  const [receipt, setReceipt] = useState('');
  const [form, setForm] = useState(null);
  const [pay, setPay] = useState({ amount: '', paid_on: '', kind: 'payment', notes: '' });
  const canEdit = isStewardPlus(user.role);
  const detailRef = useRef(null);

  async function load() {
    const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
    const data = await api.get(`/api/holdings?${q}`);
    setRows(data.holdings);
  }
  useEffect(() => { load().catch(console.error); }, [filters.hold, filters.class, filters.rent_status]);

  async function open(row) {
    const data = await api.get(`/api/holdings/${row.id}`);
    setSelected(data.holding);
    setPayments(data.payments);
    setForm(canEdit ? { ...data.holding } : null);
    setReceipt('');
    setTimeout(() => detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Holdings & Rent Ledger</h1>
        <div className="row">
          {canEdit && <button className="secondary" onClick={() => download('/api/holdings/export.csv')}>Export CSV</button>}
          {canEdit && <button onClick={() => { setSelected(null); setForm({ hold: 'Riften', district: '', name: '', class: 'House', owner: '', rent_status: 'Not recorded', rent_amount: '', notes: '', description: '', former_names: '', previous_owners: '', safe_no: '', safe_status: 'None', rent_last_paid: '' }); }}>Add holding</button>}
        </div>
      </div>
      <p className="muted">Rent is a weekly payment due every Fridas, as set down in the Code of the Rift.</p>
      <div className="panel filters">
        <input placeholder="Search" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && load()} />
        <select value={filters.hold} onChange={(e) => setFilters({ ...filters, hold: e.target.value })}>
          <option value="">All holds</option><option>Riften</option><option>Shor's Stone</option><option>Ivarstead</option>
        </select>
        <select value={filters.class} onChange={(e) => setFilters({ ...filters, class: e.target.value })}>
          <option value="">All classes</option>
          {['Business', 'Manor', 'House', 'Temple', 'Court', 'Misc', 'Barracks', 'Not stated', 'TBC'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <select value={filters.rent_status} onChange={(e) => setFilters({ ...filters, rent_status: e.target.value })}>
          <option value="">All rent statuses</option>
          {['Paid', 'Due', 'Overdue', 'Exempt', 'Not recorded', 'Vacant'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <button className="secondary" onClick={load}>Filter</button>
      </div>
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Hold</th><th>Holding</th><th>Class</th><th>Owner</th><th>Rent</th><th>Safe</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} onClick={() => open(row)} style={{ cursor: 'pointer' }}>
                <td>{row.hold}<div className="muted">{row.district}</div></td>
                <td>{row.name}<div className="muted">{row.former_names}</div></td>
                <td>{row.class}</td>
                <td>{row.owner}</td>
                <td><span className={`badge ${row.rent_status === 'Overdue' ? 'ember' : row.rent_status === 'Paid' ? 'ok' : ''}`}>{row.rent_status}</span></td>
                <td>{row.safe_no ? `${row.safe_no} · ${row.safe_status}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty>No holdings match these filters. Shor's Stone and Ivarstead currently have no named properties in the ledger.</Empty>}
      </div>
      {form && (
        <form ref={detailRef} className="panel stack" onSubmit={async (e) => {
          e.preventDefault();
          if (form.id) await api.put(`/api/holdings/${form.id}`, form);
          else await api.post('/api/holdings', form);
          setForm(null); setSelected(null); load();
        }}>
          <h2>{form.id ? `Edit ${form.name}` : 'New holding'}</h2>
          <div className="grid cards">
            {['hold', 'district', 'name', 'former_names', 'class', 'owner', 'previous_owners', 'safe_no', 'safe_status', 'rent_status', 'rent_amount', 'rent_last_paid'].map((k) => (
              <Field key={k} label={k.replaceAll('_', ' ')}><input value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></Field>
            ))}
          </div>
          <Field label="Description"><textarea value={form.description || ''} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
          <Field label="Notes"><textarea value={form.notes || ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="row">
            <button type="submit">Save</button>
            <button type="button" className="secondary" onClick={() => setForm(null)}>Close</button>
            {isAdmin(user.role) && form.id && <button type="button" className="danger" onClick={async () => { await api.del(`/api/holdings/${form.id}`); setForm(null); load(); }}>Delete</button>}
          </div>
        </form>
      )}
      {selected && canEdit && (
        <div className="panel stack">
          <h2>Rent history · {selected.name}</h2>
          <form className="row" onSubmit={async (e) => {
            e.preventDefault();
            const data = await api.post(`/api/holdings/${selected.id}/payments`, pay);
            setReceipt(data.receipt);
            const refreshed = await api.get(`/api/holdings/${selected.id}`);
            setPayments(refreshed.payments);
            setSelected(refreshed.holding);
            load();
          }}>
            <input placeholder="Septims" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
            <input type="date" value={pay.paid_on} onChange={(e) => setPay({ ...pay, paid_on: e.target.value })} />
            <select value={pay.kind} onChange={(e) => setPay({ ...pay, kind: e.target.value })}>
              <option value="payment">Payment</option><option value="partial">Partial</option><option value="overpayment">Overpayment</option>
            </select>
            <input placeholder="Notes" value={pay.notes} onChange={(e) => setPay({ ...pay, notes: e.target.value })} />
            <button type="submit">Log payment</button>
          </form>
          {payments.map((p) => (
            <div key={p.id} className="row" style={{ justifyContent: 'space-between' }}>
              <span>{p.paid_on} · {p.amount} septims · {p.kind} · {p.receipt_code}</span>
              <button className="secondary" onClick={async () => { const d = await api.get(`/api/payments/${p.id}/receipt`); setReceipt(d.receipt); }}>Receipt</button>
            </div>
          ))}
          {receipt && (
            <div className="stack">
              <pre className="legal-body">{receipt}</pre>
              <button className="secondary" onClick={() => navigator.clipboard.writeText(receipt)}>Copy in-character receipt</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Wages({ user }) {
  const [data, setData] = useState(null);
  async function load() { setData(await api.get('/api/wages')); }
  useEffect(() => { load(); }, []);
  if (!data) return <p>Counting septims…</p>;
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Wages & Salaries</h1>
        <button className="secondary" onClick={() => download('/api/wages/export.csv')}>Export CSV</button>
      </div>
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Name</th><th>Office</th><th>Salary</th><th>Cycle</th><th>Bonus</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {data.wages.map((w) => (
              <tr key={w.id}>
                <td>{w.person_name}</td><td>{w.office_title}</td>
                <td>{isAdmin(user.role) ? <input defaultValue={w.amount} onBlur={(e) => api.put(`/api/wages/${w.id}`, { ...w, amount: e.target.value }).then(load)} /> : w.amount}</td>
                <td>{isAdmin(user.role) ? (
                  <select defaultValue={w.pay_cycle} onChange={(e) => api.put(`/api/wages/${w.id}`, { ...w, pay_cycle: e.target.value }).then(load)}>
                    <option>weekly</option><option>biweekly</option><option>monthly</option><option>per-task</option>
                  </select>
                ) : w.pay_cycle}</td>
                <td>{w.bonus}</td><td>{w.status}</td>
                <td>{isAdmin(user.role) && <button onClick={() => api.post(`/api/wages/${w.id}/payout`, {}).then(load)}>Record payout</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="panel">
        <h2>Payout log</h2>
        {data.payouts.map((p) => <div key={p.id}>{p.paid_on} · {p.person_name} · {p.amount} · {p.paid_by_name}</div>)}
      </div>
    </div>
  );
}

function Materials({ user }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ name: '', category: 'Ores', quantity: 0, unit: 'units', location: 'Riften', low_stock_threshold: 5, custodian: '', notes: '' });
  const [adj, setAdj] = useState({ id: '', delta: '', reason: '' });
  async function load() { setData(await api.get('/api/materials')); }
  useEffect(() => { load(); }, []);
  if (!data) return <p>Opening the stockpile…</p>;
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Materials & Stockpile</h1>
        {isStewardPlus(user.role) && <button className="secondary" onClick={() => download('/api/materials/export.csv')}>Export CSV</button>}
      </div>
      {isStewardPlus(user.role) && (
        <form className="panel grid cards" onSubmit={async (e) => { e.preventDefault(); await api.post('/api/materials', form); load(); }}>
          {Object.keys(form).map((k) => <Field key={k} label={k}><input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></Field>)}
          <button type="submit">Add material</button>
        </form>
      )}
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Material</th><th>Qty</th><th>Location</th><th>Custodian</th><th></th></tr></thead>
          <tbody>
            {data.materials.map((m) => (
              <tr key={m.id}>
                <td>{m.name}<div className="muted">{m.category}</div></td>
                <td className={m.quantity <= m.low_stock_threshold ? 'error' : ''}>{m.quantity} {m.unit}</td>
                <td>{m.location}</td><td>{m.custodian}</td>
                <td><button className="secondary" onClick={() => setAdj({ ...adj, id: m.id })}>Adjust</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {adj.id && (
        <form className="panel row" onSubmit={async (e) => { e.preventDefault(); await api.post(`/api/materials/${adj.id}/adjust`, adj); setAdj({ id: '', delta: '', reason: '' }); load(); }}>
          <input placeholder="Delta, e.g. 5 or -2" value={adj.delta} onChange={(e) => setAdj({ ...adj, delta: e.target.value })} />
          <input placeholder="Reason" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} />
          <button type="submit">Log stock change</button>
        </form>
      )}
      <div className="panel">
        <h2>Transaction log</h2>
        {data.txns.map((t) => <div key={t.id} className="muted">{t.created_at.slice(0, 16)} · {t.username} · {t.delta} · {t.reason}</div>)}
      </div>
    </div>
  );
}

function Trade({ user }) {
  const [deals, setDeals] = useState([]);
  const [form, setForm] = useState({ partner: '', deal_type: 'Export', goods_terms: '', gold_terms: '', gold_amount: 0, recurring: false, status: 'Proposed', start_date: '', end_date: '', notes: '' });
  async function load() { setDeals((await api.get('/api/trade')).deals); }
  useEffect(() => { load(); }, []);
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Trade Deals & Contracts</h1>
        {isStewardPlus(user.role) && <button className="secondary" onClick={() => download('/api/trade/export.csv')}>Export CSV</button>}
      </div>
      {isStewardPlus(user.role) && (
        <form className="panel grid cards" onSubmit={async (e) => { e.preventDefault(); await api.post('/api/trade', form); load(); }}>
          <Field label="Partner"><input value={form.partner} onChange={(e) => setForm({ ...form, partner: e.target.value })} /></Field>
          <Field label="Type"><select value={form.deal_type} onChange={(e) => setForm({ ...form, deal_type: e.target.value })}>{['Export', 'Import', 'Barter', 'Tariff', 'Charter'].map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Status"><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{['Proposed', 'Active', 'Fulfilled', 'Breached', 'Expired'].map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Gold amount"><input value={form.gold_amount} onChange={(e) => setForm({ ...form, gold_amount: e.target.value })} /></Field>
          <Field label="Goods terms"><input value={form.goods_terms} onChange={(e) => setForm({ ...form, goods_terms: e.target.value })} /></Field>
          <Field label="Gold terms"><input value={form.gold_terms} onChange={(e) => setForm({ ...form, gold_terms: e.target.value })} /></Field>
          <label className="row"><input type="checkbox" checked={form.recurring} onChange={(e) => setForm({ ...form, recurring: e.target.checked })} /> Recurring</label>
          <button type="submit">Record deal</button>
        </form>
      )}
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Partner</th><th>Type</th><th>Status</th><th>Terms</th></tr></thead>
          <tbody>{deals.map((d) => <tr key={d.id}><td>{d.partner}</td><td>{d.deal_type}</td><td>{d.status}</td><td>{d.goods_terms} {d.gold_terms}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}

function Lawbook({ user }) {
  const [codes, setCodes] = useState([]);
  const [slug, setSlug] = useState('code-of-the-rift');
  const [sections, setSections] = useState([]);
  const [active, setActive] = useState(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [decrees, setDecrees] = useState([]);
  const [edit, setEdit] = useState(null);
  const admin = isAdmin(user.role);

  async function loadCode(next = slug) {
    const data = await api.get(`/api/laws/codes/${next}`);
    setSections(data.sections);
    setActive(data.sections[0] || null);
  }
  useEffect(() => {
    api.get('/api/laws').then((d) => { setCodes(d.codes); setDecrees(d.decrees); });
    loadCode('code-of-the-rift');
  }, []);

  async function search(e) {
    e?.preventDefault();
    const data = await api.get(`/api/laws/search?q=${encodeURIComponent(q)}&code=${slug === 'all' ? '' : slug}`);
    setResults(data.results);
  }

  return (
    <div className="stack">
      <h1>Lawbook</h1>
      <div className="tabs">
        {codes.map((c) => <button key={c.slug} className={slug === c.slug ? 'active' : ''} onClick={() => { setSlug(c.slug); setResults(null); loadCode(c.slug); }}>{c.short_title}</button>)}
      </div>
      <form className="panel row" onSubmit={search}>
        <input placeholder="Search crimes, permits, rent, contracts, licenses…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit">Search</button>
      </form>
      {results && (
        <div className="panel">
          <h2>Search results</h2>
          {results.map((r) => (
            <button key={r.id} className="secondary" style={{ display: 'block', width: '100%', marginBottom: 6, textAlign: 'left' }} onClick={() => { setSlug(r.code_slug); setActive(r); setResults(null); loadCode(r.code_slug).then(() => setActive(r)); }}>
              {r.code_title} · {r.title}
            </button>
          ))}
          {!results.length && <Empty>No matching statutes.</Empty>}
        </div>
      )}
      <div className="law-layout">
        <div className="panel toc">
          {sections.map((s) => <button key={s.id} className={active?.id === s.id ? 'active' : ''} onClick={() => setActive(s)}>{s.title}</button>)}
        </div>
        <div className="panel">
          {active ? (
            <>
              <div className="muted">{active.article} {active.classification && <span className="badge ember">{active.classification}</span>} {active.category && <span className="badge">{active.category}</span>}</div>
              <h2>{active.title}</h2>
              <div className="legal-body">{active.body || 'See the sections that follow.'}</div>
              {admin && (
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="secondary" onClick={() => setEdit({ ...active })}>Edit article</button>
                  <button className="danger" onClick={async () => { if (confirm(`Delete ${active.title}?`)) { await api.del(`/api/laws/sections/${active.id}`); setEdit(null); loadCode(slug); } }}>Delete article</button>
                </div>
              )}
            </>
          ) : <Empty>Select a section.</Empty>}
        </div>
      </div>
      {admin && (
        <div className="row">
          <button className="secondary" onClick={() => setEdit({ title: '', article: '', body: '', category: 'General', classification: '', code_slug: slug })}>Add article</button>
        </div>
      )}
      {admin && edit && (
        <form className="panel stack" onSubmit={async (e) => {
          e.preventDefault();
          if (edit.id) await api.put(`/api/laws/sections/${edit.id}`, edit);
          else await api.post(`/api/laws/codes/${edit.code_slug || slug}/sections`, edit);
          setEdit(null);
          loadCode(slug);
        }}>
          <h2>{edit.id ? 'Edit Lawbook article' : 'New Lawbook article'}</h2>
          <Field label="Title"><input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
          <Field label="Article"><input value={edit.article || ''} onChange={(e) => setEdit({ ...edit, article: e.target.value })} /></Field>
          <Field label="Body"><textarea value={edit.body || ''} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field>
          <div className="row"><button type="submit">Save article</button><button type="button" className="secondary" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
      <div className="panel">
        <h2>Court decrees</h2>
        {decrees.map((d) => <div key={d.id}><strong>{d.title}</strong> · {d.status}<p>{d.body}</p></div>)}
        {!decrees.length && <Empty>No additional decrees have been entered.</Empty>}
      </div>
    </div>
  );
}

function GuardCodex({ user }) {
  const [docs, setDocs] = useState([]);
  const [slug, setSlug] = useState('guard-charter');
  const [sections, setSections] = useState([]);
  const [active, setActive] = useState(null);
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [edit, setEdit] = useState(null);
  const admin = isAdmin(user.role);
  const readerDocs = docs.filter((d) => !['oaths', 'medals'].includes(d.slug));

  async function load(next) {
    const data = await api.get(`/api/guard-codex/${next}`);
    setSections(data.sections);
    setActive(data.sections[0] || null);
  }
  useEffect(() => {
    api.get('/api/guard-codex').then((d) => setDocs(d.documents));
    load('guard-charter');
  }, []);

  return (
    <div className="stack">
      <h1>Riften Guard Codex</h1>
      <p className="muted">Charter, duties, powers, discipline, and orientation. Oaths and honours are kept in their own halls.</p>
      <div className="tabs">
        {readerDocs.map((d) => <button key={d.slug} className={slug === d.slug ? 'active' : ''} onClick={() => { setSlug(d.slug); setResults(null); load(d.slug); }}>{d.title}</button>)}
      </div>
      <form className="panel row" onSubmit={async (e) => { e.preventDefault(); setResults((await api.get(`/api/guard-codex/search?q=${encodeURIComponent(q)}`)).results); }}>
        <input placeholder="Search the Guard Codex…" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit">Search</button>
      </form>
      {results && (
        <div className="panel">
          {results.map((r) => <button key={r.id} className="secondary" style={{ display: 'block', width: '100%', marginBottom: 6, textAlign: 'left' }} onClick={() => { setSlug(r.doc_slug); setActive(r); setResults(null); load(r.doc_slug).then(() => setActive(r)); }}>{r.doc_title} · {r.title}</button>)}
        </div>
      )}
      <div className="law-layout">
        <div className="panel toc">{sections.map((s) => <button key={s.id} className={active?.id === s.id ? 'active' : ''} onClick={() => setActive(s)}>{s.title}</button>)}</div>
        <div className="panel">
          {active && <><div className="muted">{active.article}</div><h2>{active.title}</h2><div className="legal-body">{active.body || 'See the sections that follow.'}</div>
            {admin && (
              <div className="row" style={{ marginTop: 12 }}>
                <button className="secondary" onClick={() => setEdit({ ...active })}>Edit section</button>
                <button className="danger" onClick={async () => { if (confirm(`Delete ${active.title}?`)) { await api.del(`/api/guard-codex/sections/${active.id}`); setEdit(null); load(slug); } }}>Delete section</button>
              </div>
            )}
          </>}
        </div>
      </div>
      {admin && <button className="secondary" onClick={() => setEdit({ title: '', article: '', body: '' })}>Add Guard Codex section</button>}
      {admin && edit && (
        <form className="panel stack" onSubmit={async (e) => {
          e.preventDefault();
          if (edit.id) await api.put(`/api/guard-codex/sections/${edit.id}`, edit);
          else await api.post(`/api/guard-codex/${slug}/sections`, edit);
          setEdit(null);
          load(slug);
        }}>
          <h2>{edit.id ? 'Edit Guard Codex section' : 'New Guard Codex section'}</h2>
          <Field label="Title"><input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
          <Field label="Article"><input value={edit.article || ''} onChange={(e) => setEdit({ ...edit, article: e.target.value })} /></Field>
          <Field label="Body"><textarea value={edit.body || ''} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field>
          <div className="row"><button type="submit">Save section</button><button type="button" className="secondary" onClick={() => setEdit(null)}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}

function Permissions({ user }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ holder_name: '', permit_type: '', license_type_slug: 'general-permit', location: '', conditions: '', notes: '', status: 'Active', visibility: 'court' });
  async function load() { setData(await api.get('/api/licenses')); }
  useEffect(() => { load().catch(() => setData({ types: [], licenses: [], matrix: [] })); }, []);
  if (!data) return <p>Opening the permit rolls…</p>;
  return (
    <div className="stack">
      <h1>Permissions & Licenses</h1>
      <div className="panel table-wrap">
        <h2>Role permissions</h2>
        <table>
          <thead><tr><th>Area</th><th>Jarl</th><th>Head Steward</th><th>Admin</th><th>Steward</th><th>Court</th><th>Guard</th></tr></thead>
          <tbody>{(data.matrix || []).map((r) => <tr key={r.area}><td>{r.area}</td><td>{r.jarl}</td><td>{r.head_steward}</td><td>{r.admin}</td><td>{r.steward}</td><td>{r.court_member}</td><td>{r.guard}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="panel">
        <h2>Permit types from the Code of the Rift</h2>
        {data.types.map((t) => <div key={t.slug}><strong>{t.name}</strong> <span className="muted">{t.code_ref}</span><p>{t.description}</p></div>)}
      </div>
      {isAdmin(user.role) && (
        <form className="panel grid cards" onSubmit={async (e) => {
          e.preventDefault();
          const type = data.types.find((t) => t.slug === form.license_type_slug);
          await api.post('/api/licenses', { ...form, permit_type: type?.name || form.permit_type });
          load();
        }}>
          <Field label="Holder"><input value={form.holder_name} onChange={(e) => setForm({ ...form, holder_name: e.target.value })} /></Field>
          <Field label="Type"><select value={form.license_type_slug} onChange={(e) => setForm({ ...form, license_type_slug: e.target.value })}>{data.types.map((t) => <option key={t.slug} value={t.slug}>{t.name}</option>)}</select></Field>
          <Field label="Location"><input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></Field>
          <Field label="Conditions"><input value={form.conditions} onChange={(e) => setForm({ ...form, conditions: e.target.value })} /></Field>
          <button type="submit">Grant permit</button>
        </form>
      )}
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Holder</th><th>Permit</th><th>Status</th><th>Location</th></tr></thead>
          <tbody>{data.licenses.map((l) => <tr key={l.id}><td>{l.holder_name}</td><td>{l.permit_type}</td><td>{l.status}</td><td>{l.location}</td></tr>)}</tbody>
        </table>
        {!data.licenses.length && <Empty>No permits have been granted yet.</Empty>}
      </div>
    </div>
  );
}

function Oaths({ user }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ name: '', oath_text_id: '', sworn_on: '', witness: '', notes: '' });
  const [textForm, setTextForm] = useState(null);
  async function load() { setData(await api.get('/api/oaths')); }
  useEffect(() => { load(); }, []);
  if (!data) return <p>Opening the oath-roll…</p>;
  return (
    <div className="stack">
      <h1>Sworn Oaths Registry</h1>
      {isAdmin(user.role) && <button className="secondary" onClick={() => setTextForm({ numeral: '', title: '', body: '', oath_text: '', restricted: false })}>Add official oath</button>}
      {data.texts.map((oath) => (
        <div className="panel" key={oath.id}>
          <div className="row"><h2>{oath.numeral}. {oath.title}</h2>{oath.restricted ? <span className="badge ember">Restricted</span> : null}</div>
          <div className="legal-body">{oath.oath_text || oath.body}</div>
          {isAdmin(user.role) && (
            <div className="row">
              <button className="secondary" onClick={() => setTextForm({ ...oath, restricted: !!oath.restricted })}>Edit oath</button>
              <button className="danger" onClick={async () => { if (confirm(`Delete ${oath.title}?`)) { await api.del(`/api/oaths/texts/${oath.id}`); load(); } }}>Delete oath</button>
            </div>
          )}
        </div>
      ))}
      {textForm && (
        <form className="panel stack" onSubmit={async (e) => {
          e.preventDefault();
          if (textForm.id) await api.put(`/api/oaths/texts/${textForm.id}`, textForm);
          else await api.post('/api/oaths/texts', textForm);
          setTextForm(null);
          load();
        }}>
          <h2>{textForm.id ? 'Edit official oath' : 'New official oath'}</h2>
          <Field label="Numeral"><input value={textForm.numeral} onChange={(e) => setTextForm({ ...textForm, numeral: e.target.value })} /></Field>
          <Field label="Title"><input value={textForm.title} onChange={(e) => setTextForm({ ...textForm, title: e.target.value })} /></Field>
          <Field label="Oath text"><textarea value={textForm.oath_text || textForm.body || ''} onChange={(e) => setTextForm({ ...textForm, oath_text: e.target.value, body: e.target.value })} /></Field>
          <label className="row"><input type="checkbox" checked={!!textForm.restricted} onChange={(e) => setTextForm({ ...textForm, restricted: e.target.checked })} /> Restricted</label>
          <div className="row"><button type="submit">Save oath</button><button type="button" className="secondary" onClick={() => setTextForm(null)}>Cancel</button></div>
        </form>
      )}
      {(isAdmin(user.role) || user.role === 'steward') && (
        <form className="panel grid cards" onSubmit={async (e) => { e.preventDefault(); await api.post('/api/oaths', form); load(); }}>
          <Field label="Sworn by"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Oath"><select value={form.oath_text_id} onChange={(e) => setForm({ ...form, oath_text_id: e.target.value })}><option value="">Select official oath</option>{data.texts.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</select></Field>
          <Field label="Date sworn"><input type="date" value={form.sworn_on} onChange={(e) => setForm({ ...form, sworn_on: e.target.value })} /></Field>
          <Field label="Witness"><input value={form.witness} onChange={(e) => setForm({ ...form, witness: e.target.value })} /></Field>
          <button type="submit">Record oath</button>
        </form>
      )}
      <div className="panel">
        <h2>Who has sworn</h2>
        {data.oaths.map((o) => <div key={o.id} className="row" style={{ justifyContent: 'space-between' }}><span>{o.sworn_on} · {o.name} · {o.oath_type} · witness {o.witness || '—'}</span>{isAdmin(user.role) && <button className="danger" onClick={async () => { await api.del(`/api/oaths/${o.id}`); load(); }}>Remove</button>}</div>)}
        {!data.oaths.length && <Empty>No sworn oaths have been logged yet.</Empty>}
      </div>
    </div>
  );
}

function Medals({ user }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ medal_id: '', person_id: '', awarded_on: '', rank_at_award: '', reason: '', clasp: '', posthumous: false });
  const [medalForm, setMedalForm] = useState(null);
  async function load() { setData(await api.get('/api/medals')); }
  useEffect(() => { load(); }, []);
  if (!data) return <p>Opening the Roll of Honours…</p>;
  const classes = [...new Set(data.medals.map((m) => m.class_name))];
  const grouped = (cls) => {
    const map = new Map();
    for (const medal of data.medals.filter((m) => m.class_name === cls)) {
      const base = medal.grade ? medal.name.replace(` — ${medal.grade}`, '') : medal.name;
      if (!map.has(base)) map.set(base, { base, description: medal.description, grades: [] });
      if (medal.grade) map.get(base).grades.push(medal.grade);
    }
    return [...map.values()];
  };
  return (
    <div className="stack">
      <h1>Honours, Decorations & Awards</h1>
      {isAdmin(user.role) && <button className="secondary" onClick={() => setMedalForm({ name: '', description: '', class_name: 'Decorations', grade: '', rank_order: 0 })}>Add honour / medal</button>}
      {medalForm && (
        <form className="panel stack" onSubmit={async (e) => {
          e.preventDefault();
          if (medalForm.id) await api.put(`/api/medals/${medalForm.id}`, medalForm);
          else await api.post('/api/medals', medalForm);
          setMedalForm(null);
          load();
        }}>
          <h2>{medalForm.id ? 'Edit honour' : 'New honour'}</h2>
          <Field label="Name"><input value={medalForm.name} onChange={(e) => setMedalForm({ ...medalForm, name: e.target.value })} /></Field>
          <Field label="Class"><input value={medalForm.class_name || ''} onChange={(e) => setMedalForm({ ...medalForm, class_name: e.target.value })} /></Field>
          <Field label="Grade"><input value={medalForm.grade || ''} onChange={(e) => setMedalForm({ ...medalForm, grade: e.target.value })} /></Field>
          <Field label="Description"><textarea value={medalForm.description || ''} onChange={(e) => setMedalForm({ ...medalForm, description: e.target.value })} /></Field>
          <div className="row"><button type="submit">Save honour</button><button type="button" className="secondary" onClick={() => setMedalForm(null)}>Cancel</button></div>
        </form>
      )}
      {classes.map((cls) => (
        <div className="panel" key={cls}>
          <h2>{cls}</h2>
          {grouped(cls).map((m) => (
            <div key={m.base} style={{ marginBottom: '0.7rem' }}>
              <strong>{m.base}</strong>
              {m.grades.length ? <div className="row">{m.grades.map((g) => <span className="badge" key={g}>{g}</span>)}</div> : null}
              <div className="legal-body">{m.description}</div>
              {isAdmin(user.role) && data.medals.filter((medal) => (medal.grade ? medal.name.replace(` — ${medal.grade}`, '') : medal.name) === m.base && medal.class_name === cls).map((medal) => (
                <div className="row" key={medal.id}>
                  <button className="secondary" onClick={() => setMedalForm({ ...medal })}>Edit {medal.name}</button>
                  <button className="danger" onClick={async () => { if (confirm(`Delete ${medal.name}?`)) { await api.del(`/api/medals/${medal.id}`); load(); } }}>Delete</button>
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
      {isAdmin(user.role) && (
        <form className="panel grid cards" onSubmit={async (e) => { e.preventDefault(); await api.post('/api/medals/awards', form); load(); }}>
          <Field label="Decoration"><select value={form.medal_id} onChange={(e) => setForm({ ...form, medal_id: e.target.value })}><option value="">Select</option>{data.medals.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
          <Field label="Recipient"><select value={form.person_id} onChange={(e) => setForm({ ...form, person_id: e.target.value })}><option value="">Select</option>{data.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Date"><input type="date" value={form.awarded_on} onChange={(e) => setForm({ ...form, awarded_on: e.target.value })} /></Field>
          <Field label="Rank at award"><input value={form.rank_at_award} onChange={(e) => setForm({ ...form, rank_at_award: e.target.value })} /></Field>
          <Field label="Reason / citation"><input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></Field>
          <Field label="Clasp"><input value={form.clasp} onChange={(e) => setForm({ ...form, clasp: e.target.value })} /></Field>
          <label className="row"><input type="checkbox" checked={form.posthumous} onChange={(e) => setForm({ ...form, posthumous: e.target.checked })} /> Posthumous</label>
          <button type="submit">Enter on the Roll of Honours</button>
        </form>
      )}
      <div className="panel">
        <h2>Awards log</h2>
        {data.awards.map((a) => <div key={a.id} className="row" style={{ justifyContent: 'space-between' }}><span>{a.awarded_on} · {a.person_name} · {a.medal_name} · {a.reason}</span>{isAdmin(user.role) && <button className="danger" onClick={async () => { await api.del(`/api/medals/awards/${a.id}`); load(); }}>Remove</button>}</div>)}
        {!data.awards.length && <Empty>No decorations have been bestowed yet.</Empty>}
      </div>
    </div>
  );
}

function Letters({ user }) {
  const [letters, setLetters] = useState([]);
  const [open, setOpen] = useState(null);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState(1);
  async function load() { setLetters((await api.get('/api/letters')).letters); }
  useEffect(() => { load(); }, []);
  return (
    <div className="stack">
      <h1>Letters & Missives</h1>
      {isCourtPlus(user.role) && (
        <form className="panel stack" onSubmit={async (e) => {
          e.preventDefault();
          const form = new FormData(e.target);
          await api.upload('/api/letters', form);
          e.target.reset();
          load();
        }}>
          <div className="grid cards">
            <Field label="Title"><input name="title" required /></Field>
            <Field label="Sender"><input name="sender" /></Field>
            <Field label="Recipient"><input name="recipient" /></Field>
            <Field label="In-game date"><input name="ingame_date" /></Field>
            <Field label="Category"><select name="category"><option>Diplomatic</option><option>Trade</option><option>Guard Report</option><option>Decree</option><option>Intelligence</option><option>Personal</option></select></Field>
            <Field label="Visibility"><select name="visibility"><option value="public">Public</option><option value="court">All Court</option><option value="high_court">High Court & Stewards</option><option value="jarl_head">Jarl & Head Steward Only</option></select></Field>
          </div>
          <Field label="Transcription / summary"><textarea name="transcription" /></Field>
          <Field label="Screenshots (PNG/JPG/WebP, multi-page)"><input name="pages" type="file" accept="image/png,image/jpeg,image/webp" multiple required /></Field>
          <button type="submit">Archive letter</button>
        </form>
      )}
      <div className="grid cards">
        {letters.map((letter) => (
          <button key={letter.id} className="card letter-card" onClick={() => { setOpen(letter); setPage(0); setZoom(1); }}>
            <strong>{letter.title}</strong>
            <div className="muted">{letter.sender} → {letter.recipient}</div>
            <div className="muted">{letter.pages.length} page(s) · {letter.visibility} · {letter.category}</div>
            {letter.transcription ? <p className="muted">{letter.transcription}</p> : null}
          </button>
        ))}
      </div>
      {!letters.length && <Empty>No letters are visible to your rank.</Empty>}
      {open && (
        <div className="lightbox">
          <div className="lightbox-bar">
            <div>{open.title} · page {page + 1}/{open.pages.length}</div>
            <div className="row">
              <button className="secondary" onClick={() => setZoom((z) => Math.max(0.5, z - 0.2))}>Zoom −</button>
              <button className="secondary" onClick={() => setZoom((z) => z + 0.2)}>Zoom +</button>
              <button className="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Prev</button>
              <button className="secondary" disabled={page >= open.pages.length - 1} onClick={() => setPage((p) => p + 1)}>Next</button>
              <button onClick={() => setOpen(null)}>Close</button>
            </div>
          </div>
          <div className="lightbox-stage">
            <img alt={open.title} src={`/api/letters/${open.id}/pages/${open.pages[page].id}`} style={{ transform: `scale(${zoom})` }} />
          </div>
        </div>
      )}
    </div>
  );
}

function Notices({ user }) {
  const [notices, setNotices] = useState([]);
  async function load() { setNotices((await api.get('/api/notices')).notices); }
  useEffect(() => { load(); }, []);
  return (
    <div className="stack">
      <h1>Court Notices</h1>
      {isStewardPlus(user.role) && (
        <form className="panel stack" onSubmit={async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          await api.post('/api/notices', { title: fd.get('title'), body: fd.get('body'), pinned: fd.get('pinned') === 'on', visibility: fd.get('visibility') });
          e.target.reset(); load();
        }}>
          <Field label="Title"><input name="title" required /></Field>
          <Field label="Body"><textarea name="body" required /></Field>
          <Field label="Visibility"><select name="visibility"><option value="public">Public</option><option value="court">Court</option></select></Field>
          <label className="row"><input type="checkbox" name="pinned" /> Pin to dashboard</label>
          <button type="submit">Post notice</button>
        </form>
      )}
      {notices.map((n) => <div className="panel notice" key={n.id}><strong>{n.title}</strong><div className="muted">{n.posted_on} · {n.visibility}</div><p>{n.body}</p></div>)}
    </div>
  );
}

function Audit() {
  const [rows, setRows] = useState([]);
  useEffect(() => { api.get('/api/audit').then((d) => setRows(d.audit)); }, []);
  return (
    <div className="stack">
      <h1>Audit Log</h1>
      <div className="panel">{rows.map((r) => <div key={r.id} className="muted">{r.created_at.replace('T', ' ').slice(0, 19)} · {r.username} · {r.summary}</div>)}</div>
    </div>
  );
}

function Admin() {
  const [data, setData] = useState(null);
  const [userForm, setUserForm] = useState({ username: '', password: '', display_name: '', role: 'guard' });
  const [invite, setInvite] = useState({ role: 'guard', max_uses: 1, note: '' });
  async function load() { setData(await api.get('/api/admin/users')); }
  useEffect(() => { load(); }, []);
  if (!data) return <p>Opening the rolls of office…</p>;
  return (
    <div className="stack">
      <h1>Admin & Invites</h1>
      <SiteAdmin />
      <form className="panel grid cards" onSubmit={async (e) => { e.preventDefault(); await api.post('/api/admin/users', userForm); load(); }}>
        <Field label="Username"><input value={userForm.username} onChange={(e) => setUserForm({ ...userForm, username: e.target.value })} /></Field>
        <Field label="Password"><input value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} /></Field>
        <Field label="Display name"><input value={userForm.display_name} onChange={(e) => setUserForm({ ...userForm, display_name: e.target.value })} /></Field>
        <Field label="Role"><select value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}>{Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <button type="submit">Create account</button>
      </form>
      <form className="panel row" onSubmit={async (e) => { e.preventDefault(); const d = await api.post('/api/admin/invites', invite); alert(`Invite code: ${d.code}`); load(); }}>
        <select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })}>{Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <input type="number" min="1" value={invite.max_uses} onChange={(e) => setInvite({ ...invite, max_uses: e.target.value })} />
        <button type="submit">Generate invite</button>
      </form>
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>User</th><th>Role</th><th>Active</th></tr></thead>
          <tbody>{data.users.map((u) => (
            <tr key={u.id}>
              <td>{u.display_name} <span className="muted">@{u.username}</span></td>
              <td>
                <select defaultValue={u.role} onChange={(e) => api.put(`/api/admin/users/${u.id}`, { ...u, role: e.target.value }).then(load)}>
                  {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </td>
              <td>{u.active ? 'Yes' : 'No'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="panel">
        <h2>Invite codes</h2>
        {data.invites.map((i) => <div key={i.id}>{i.code} · {ROLE_LABELS[i.role]} · uses {i.uses}/{i.max_uses} {i.revoked ? '· revoked' : <button className="secondary" onClick={() => api.post(`/api/admin/invites/${i.id}/revoke`, {}).then(load)}>Revoke</button>}</div>)}
      </div>
    </div>
  );
}

function Account() {
  const [form, setForm] = useState({ current_password: '', new_password: '' });
  const [msg, setMsg] = useState('');
  return (
    <form className="panel stack" onSubmit={async (e) => {
      e.preventDefault();
      try { await api.post('/api/auth/password', form); setMsg('Password changed.'); } catch (err) { setMsg(err.message); }
    }}>
      <h1>Account</h1>
      <Field label="Current password"><input type="password" value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} /></Field>
      <Field label="New password"><input type="password" value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} /></Field>
      <button type="submit">Change password</button>
      {msg && <div>{msg}</div>}
    </form>
  );
}

export default function App() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  if (user === undefined) return <div className="login-wrap">Opening the gates…</div>;
  if (!user) return <Login onLogin={setUser} />;
  return (
    <Shell user={user} onLogout={async () => { await api.post('/api/auth/logout', {}); setUser(null); navigate('/'); }}>
      <Routes>
        <Route path="/" element={<Dashboard user={user} />} />
        <Route path="/holdings" element={isCourtPlus(user.role) ? <Holdings user={user} /> : <Navigate to="/" />} />
        <Route path="/roster" element={<Roster user={user} />} />
        <Route path="/wages" element={isStewardPlus(user.role) ? <Wages user={user} /> : <Navigate to="/" />} />
        <Route path="/materials" element={isCourtPlus(user.role) ? <Materials user={user} /> : <Navigate to="/" />} />
        <Route path="/trade" element={isCourtPlus(user.role) ? <Trade user={user} /> : <Navigate to="/" />} />
        <Route path="/laws" element={<Lawbook user={user} />} />
        <Route path="/guard" element={<GuardCodex user={user} />} />
        <Route path="/honours" element={<Medals user={user} />} />
        <Route path="/permissions" element={<Permissions user={user} />} />
        <Route path="/oaths" element={<Oaths user={user} />} />
        <Route path="/letters" element={<Letters user={user} />} />
        <Route path="/notices" element={<Notices user={user} />} />
        <Route path="/audit" element={isAdmin(user.role) ? <Audit /> : <Navigate to="/" />} />
        <Route path="/admin" element={isAdmin(user.role) ? <Admin /> : <Navigate to="/" />} />
        <Route path="/settings" element={isAdmin(user.role) ? <div className="stack"><h1>Site & Chancery Customization</h1><SiteAdmin /></div> : <Navigate to="/" />} />
        <Route path="/account" element={<Account />} />
      </Routes>
    </Shell>
  );
}
