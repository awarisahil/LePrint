import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../supabaseClient';
import { apiFetch } from '../../lib/api';

const fmt = (n) => `₹${Number(n).toFixed(2)}`;
const FILTERS = ['REQUESTED', 'APPROVED', 'PAID', 'REJECTED', 'ALL'];

const STATUS_STYLES = {
  REQUESTED: 'bg-yellow-100 text-yellow-800',
  APPROVED: 'bg-blue-100 text-blue-800',
  PAID: 'bg-green-100 text-green-800',
  REJECTED: 'bg-red-100 text-red-800',
};

export default function AdminDashboard() {
  const { user, signOut } = useAuth();
  const [status, setStatus] = useState('REQUESTED');
  const [payouts, setPayouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [notes, setNotes] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Stats
  const [stats, setStats] = useState(null);

  // Pricing editor
  const [pricing, setPricing] = useState([]);
  const [priceDrafts, setPriceDrafts] = useState({});
  const [priceBusyId, setPriceBusyId] = useState(null);

  // Vendor management
  const [vendors, setVendors] = useState([]);
  const [commDrafts, setCommDrafts] = useState({});
  const [vendorBusyId, setVendorBusyId] = useState(null);

  // ---------------- payouts ----------------
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = status === 'ALL' ? '' : `?status=${status}`;
      const { payouts: list } = await apiFetch(`/api/admin/payouts${query}`);
      setPayouts(list);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  const decide = async (id, decision) => {
    setError('');
    setNotice('');
    setBusyId(id);
    try {
      await apiFetch(`/api/admin/payouts/${id}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision, admin_notes: notes[id]?.trim() || null }),
      });
      setNotice(`Payout ${decision.toLowerCase()} — vendor wallet updated automatically.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  };

  // ---------------- stats / pricing / vendors ----------------
  const loadStats = useCallback(() => {
    apiFetch('/api/admin/stats')
      .then(({ stats: s }) => setStats(s))
      .catch((err) => setError(err.message));
  }, []);

  const loadPricing = useCallback(() => {
    supabase
      .from('pricing_rules')
      .select('*')
      .order('format')
      .then(({ data }) => setPricing(data ?? []));
  }, []);

  const loadVendors = useCallback(() => {
    apiFetch('/api/admin/vendors')
      .then(({ vendors: list }) => {
        setVendors(list);
        const drafts = {};
        for (const v of list) {
          drafts[v.id] = {
            commission_type: v.vendor_profiles?.commission_type ?? 'PERCENTAGE',
            commission_rate: v.vendor_profiles?.commission_rate ?? 0,
          };
        }
        setCommDrafts(drafts);
      })
      .catch((err) => setError(err.message));
  }, []);

  useEffect(() => {
    loadStats();
    loadPricing();
    loadVendors();
  }, [loadStats, loadPricing, loadVendors]);

  const savePrice = async (rule) => {
    setError('');
    setNotice('');
    setPriceBusyId(rule.id);
    try {
      const value = Number(priceDrafts[rule.id]);
      if (!Number.isFinite(value) || value < 0) throw new Error('Price must be a non-negative number');
      const { error: upErr } = await supabase
        .from('pricing_rules')
        .update({ base_price: value })
        .eq('id', rule.id);
      if (upErr) throw new Error(upErr.message);
      setNotice(`${rule.format} price updated to ₹${value}.`);
      loadPricing();
    } catch (err) {
      setError(err.message);
    } finally {
      setPriceBusyId(null);
    }
  };

  const saveCommission = async (vendorId) => {
    setError('');
    setNotice('');
    setVendorBusyId(vendorId);
    try {
      const draft = commDrafts[vendorId];
      await apiFetch(`/api/admin/vendors/${vendorId}/commission`, {
        method: 'PUT',
        body: JSON.stringify({
          commission_type: draft.commission_type,
          commission_rate: Number(draft.commission_rate),
        }),
      });
      setNotice('Commission updated — applies to the next job the vendor generates.');
      loadVendors();
    } catch (err) {
      setError(err.message);
    } finally {
      setVendorBusyId(null);
    }
  };

  const pending = payouts.filter((p) => p.status === 'REQUESTED');
  const pendingTotal = pending.reduce((sum, p) => sum + Number(p.amount), 0);

  const statCards = stats
    ? [
        { label: 'Revenue (paid)', value: fmt(stats.revenue) },
        { label: 'Completed jobs', value: stats.completed_jobs },
        { label: 'Failed jobs', value: stats.failed_jobs },
        { label: 'Commission earned by vendors', value: fmt(stats.commission_earned) },
        { label: 'Payouts paid', value: fmt(stats.payouts_paid) },
        { label: 'Funds held (payouts)', value: fmt(stats.payouts_held) },
        { label: 'Customers', value: stats.customers },
        { label: 'Vendors', value: stats.vendors },
      ]
    : [];

  return (
    <div className="max-w-6xl mx-auto mt-10 p-6">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Admin Dashboard</h1>
        <button onClick={signOut} className="text-sm text-red-600 underline">Sign out</button>
      </div>
      <p className="text-gray-600 text-sm">Signed in as {user?.email}</p>

      {error && <p className="text-red-600 text-sm mt-3">{error}</p>}
      {notice && <p className="text-green-700 text-sm mt-3">{notice}</p>}

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
        {statCards.map((card) => (
          <div key={card.label} className="p-3 border rounded bg-gray-50">
            <div className="text-xs text-gray-500 uppercase">{card.label}</div>
            <div className="text-xl font-bold">{card.value}</div>
          </div>
        ))}
      </div>

      {/* Payouts */}
      <h2 className="font-semibold mt-10">Payout requests</h2>
      <div className="flex flex-wrap items-center gap-2 mt-3">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setStatus(f)}
            className={`px-3 py-1 rounded text-sm font-medium border ${
              status === f ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700'
            }`}
          >
            {f === 'ALL' ? 'All' : f.charAt(0) + f.slice(1).toLowerCase()}
          </button>
        ))}
        {status === 'REQUESTED' && !loading && (
          <span className="ml-auto text-sm text-gray-600">
            {pending.length} pending · total {fmt(pendingTotal)}
          </span>
        )}
      </div>

      {loading ? (
        <p className="text-gray-500 text-sm mt-6">Loading…</p>
      ) : payouts.length === 0 ? (
        <p className="text-gray-500 text-sm mt-6">No {status === 'ALL' ? '' : status.toLowerCase() + ' '}payout requests.</p>
      ) : (
        <table className="w-full text-sm mt-4 border rounded">
          <thead>
            <tr className="text-left border-b bg-gray-50">
              <th className="p-2">Requested</th>
              <th className="p-2">Vendor</th>
              <th className="p-2">Amount</th>
              <th className="p-2">Status</th>
              <th className="p-2 w-56">Admin notes</th>
              <th className="p-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {payouts.map((p) => (
              <tr key={p.id} className="border-b align-top">
                <td className="p-2 whitespace-nowrap">{new Date(p.created_at).toLocaleString()}</td>
                <td className="p-2">
                  {p.vendor?.email ?? '—'}
                  {p.vendor?.full_name && <div className="text-xs text-gray-500">{p.vendor.full_name}</div>}
                </td>
                <td className="p-2 font-medium">{fmt(p.amount)}</td>
                <td className="p-2">
                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${STATUS_STYLES[p.status] ?? 'bg-gray-100'}`}>
                    {p.status}
                  </span>
                  {p.admin_notes && <div className="text-xs text-gray-500 mt-1">{p.admin_notes}</div>}
                </td>
                <td className="p-2">
                  <input
                    type="text"
                    value={notes[p.id] ?? ''}
                    onChange={(e) => setNotes((n) => ({ ...n, [p.id]: e.target.value }))}
                    placeholder="Note to vendor (optional)"
                    disabled={p.status !== 'REQUESTED'}
                    className="w-full p-1 border rounded text-xs disabled:bg-gray-100"
                  />
                </td>
                <td className="p-2">
                  {p.status === 'REQUESTED' ? (
                    <div className="flex flex-wrap gap-2">
                      <button
                        onClick={() => decide(p.id, 'APPROVED')}
                        disabled={busyId === p.id}
                        className="px-2 py-1 rounded text-xs font-medium bg-blue-600 text-white disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => decide(p.id, 'PAID')}
                        disabled={busyId === p.id}
                        className="px-2 py-1 rounded text-xs font-medium bg-green-600 text-white disabled:opacity-50"
                      >
                        Mark paid
                      </button>
                      <button
                        onClick={() => decide(p.id, 'REJECTED')}
                        disabled={busyId === p.id}
                        className="px-2 py-1 rounded text-xs font-medium bg-red-600 text-white disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-gray-400">decided</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* Pricing editor */}
      <h2 className="font-semibold mt-10">Pricing</h2>
      <table className="w-full text-sm mt-4 border rounded max-w-2xl">
        <thead>
          <tr className="text-left border-b bg-gray-50">
            <th className="p-2">Format</th>
            <th className="p-2">Currency</th>
            <th className="p-2">Base price</th>
            <th className="p-2"></th>
          </tr>
        </thead>
        <tbody>
          {pricing.map((rule) => (
            <tr key={rule.id} className="border-b">
              <td className="p-2 font-medium">{rule.format}</td>
              <td className="p-2">{rule.currency}</td>
              <td className="p-2">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={priceDrafts[rule.id] ?? rule.base_price}
                  onChange={(e) => setPriceDrafts((d) => ({ ...d, [rule.id]: e.target.value }))}
                  className="w-28 p-1 border rounded"
                />
              </td>
              <td className="p-2">
                <button
                  onClick={() => savePrice(rule)}
                  disabled={priceBusyId === rule.id}
                  className="px-3 py-1 rounded text-xs font-medium bg-blue-600 text-white disabled:opacity-50"
                >
                  {priceBusyId === rule.id ? 'Saving…' : 'Save'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-gray-500 mt-2">New prices apply to jobs created after saving.</p>

      {/* Vendor management */}
      <h2 className="font-semibold mt-10">Vendors</h2>
      {vendors.length === 0 ? (
        <p className="text-gray-500 text-sm mt-4">No vendors yet.</p>
      ) : (
        <table className="w-full text-sm mt-4 border rounded">
          <thead>
            <tr className="text-left border-b bg-gray-50">
              <th className="p-2">Vendor</th>
              <th className="p-2">Business</th>
              <th className="p-2">Wallet</th>
              <th className="p-2">Commission type</th>
              <th className="p-2">Rate</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {vendors.map((v) => {
              const draft = commDrafts[v.id] ?? {};
              const dirty =
                draft.commission_type !== v.vendor_profiles?.commission_type ||
                Number(draft.commission_rate) !== Number(v.vendor_profiles?.commission_rate);
              return (
                <tr key={v.id} className="border-b">
                  <td className="p-2">
                    {v.email}
                    {v.full_name && <div className="text-xs text-gray-500">{v.full_name}</div>}
                  </td>
                  <td className="p-2">{v.vendor_profiles?.business_name ?? '—'}</td>
                  <td className="p-2">{fmt(v.vendor_profiles?.wallet_balance ?? 0)}</td>
                  <td className="p-2">
                    <select
                      value={draft.commission_type ?? 'PERCENTAGE'}
                      onChange={(e) =>
                        setCommDrafts((d) => ({ ...d, [v.id]: { ...draft, commission_type: e.target.value } }))
                      }
                      className="p-1 border rounded bg-white"
                    >
                      <option value="PERCENTAGE">Percentage</option>
                      <option value="FLAT">Flat</option>
                    </select>
                  </td>
                  <td className="p-2">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={draft.commission_rate ?? 0}
                      onChange={(e) =>
                        setCommDrafts((d) => ({ ...d, [v.id]: { ...draft, commission_rate: e.target.value } }))
                      }
                      className="w-24 p-1 border rounded"
                    />
                  </td>
                  <td className="p-2">
                    <button
                      onClick={() => saveCommission(v.id)}
                      disabled={vendorBusyId === v.id || !dirty}
                      className="px-3 py-1 rounded text-xs font-medium bg-blue-600 text-white disabled:opacity-50"
                    >
                      {vendorBusyId === v.id ? 'Saving…' : 'Save'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="text-xs text-gray-500 mt-2">
        Flat rate = fixed ₹ per generated job (capped at the job's price). Percentage = % of the charged amount.
      </p>
    </div>
  );
}
