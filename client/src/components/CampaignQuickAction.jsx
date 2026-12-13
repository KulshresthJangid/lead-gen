import { useState, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Check, Layers } from 'lucide-react';
import { useCampaign } from '../context/CampaignContext.jsx';

// Dashboard header action: shows the active campaign and switches it in one click.
export default function CampaignQuickAction() {
  const { campaigns, currentCampaign, selectCampaign } = useCampaign();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  if (campaigns.length === 0) {
    return <Link to="/campaigns" className="btn-secondary"><Layers className="w-4 h-4" />Create campaign</Link>;
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="btn-secondary max-w-[220px]"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <Layers className="w-4 h-4 flex-shrink-0" />
        <span className="truncate">{currentCampaign?.name || 'Select campaign'}</span>
        <ChevronDown className="w-3.5 h-3.5 flex-shrink-0 opacity-60" />
      </button>

      {open && (
        <ul
          role="listbox"
          className="absolute right-0 top-full mt-1 min-w-[220px] rounded-md py-1 z-50"
          style={{ backgroundColor: 'var(--card)', border: '1px solid var(--border-md)', boxShadow: 'var(--shadow-md)' }}
        >
          {campaigns.map((c) => {
            const active = c.id === currentCampaign?.id;
            return (
              <li key={c.id} role="option" aria-selected={active}>
                <button
                  onClick={() => { selectCampaign(c); setOpen(false); }}
                  className="w-full flex items-center justify-between gap-3 px-3 py-2 text-sm text-left"
                  style={{ color: active ? 'var(--text-1)' : 'var(--text-2)' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'var(--hover)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <span className="truncate">{c.name}</span>
                  {active && <Check className="w-3.5 h-3.5 flex-shrink-0" />}
                </button>
              </li>
            );
          })}
          <li className="mt-1 pt-1" style={{ borderTop: '1px solid var(--border)' }}>
            <Link to="/campaigns" onClick={() => setOpen(false)} className="block px-3 py-2 text-sm" style={{ color: 'var(--text-3)' }}>
              Manage campaigns
            </Link>
          </li>
        </ul>
      )}
    </div>
  );
}
