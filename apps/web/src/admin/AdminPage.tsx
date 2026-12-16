import { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import type { AdminData } from './dataSource';
import { PlayerStatsTab, ProfilesTab, RoomDetailTab, RoomsTab } from './tabs';
import { Button, Loading, Notice } from './ui';
import { useAsync } from './useAsync';

const TABS = [
  { id: 'profiles', label: 'Profiles' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'room', label: 'Room detail' },
  { id: 'stats', label: 'Player stats' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const isTab = (v: string | null): v is TabId => TABS.some((t) => t.id === v);

export function AdminPage({ data }: { data: AdminData }) {
  const auth = useAuth();
  if (auth.status === 'loading') return <Loading what="your account" />;
  if (auth.status === 'signed-out') {
    return (
      <Notice title="Sign in to see the admin report.">
        <Link to="/login?next=/admin" className="font-medium text-felt underline underline-offset-4">
          Sign in
        </Link>
      </Notice>
    );
  }
  return <AdminGate data={data} userId={auth.session?.user.id ?? ''} />;
}

function AdminGate({ data, userId }: { data: AdminData; userId: string }) {
  const admin = useAsync(() => data.isAdmin(), `admin-${userId}`);
  if (admin.status === 'loading') return <Loading what="permissions" />;
  if (admin.status === 'error') {
    return (
      <Notice tone="danger" title="Could not check your permissions">
        {admin.error}
      </Notice>
    );
  }
  if (!admin.data) {
    return (
      <Notice title="This page is for admins only.">
        Your account does not have admin access. An admin can grant it in the Supabase SQL editor.
      </Notice>
    );
  }
  return <AdminReport data={data} />;
}

function AdminReport({ data }: { data: AdminData }) {
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab');
  const tab: TabId = isTab(tabParam) ? tabParam : 'rooms';
  const roomId = params.get('room');
  const [refreshKey, setRefreshKey] = useState(0);
  const rooms = useAsync(() => data.rooms(), `rooms-${refreshKey}`);

  const go = useCallback(
    (next: TabId, room?: string | null) => {
      const p = new URLSearchParams();
      p.set('tab', next);
      const r = room === undefined ? roomId : room;
      if (r) p.set('room', r);
      setParams(p);
    },
    [roomId, setParams],
  );
  const openRoom = useCallback((id: string) => go('room', id), [go]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Game records</h1>
          <p className="mt-1 text-sm text-ink-soft">Every sign-up, room and game, read live from the database. Nothing here can be changed.</p>
        </div>
        <Button onClick={() => setRefreshKey((k) => k + 1)}>Refresh</Button>
      </div>

      <div role="tablist" aria-label="Report" className="mt-6 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((t) => {
          const selected = t.id === tab;
          return (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              onClick={() => go(t.id)}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
                selected ? 'border-felt text-ink' : 'border-transparent text-ink-soft hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="pt-6">
        {tab === 'profiles' && <ProfilesTab data={data} refreshKey={refreshKey} />}
        {tab === 'stats' && <PlayerStatsTab data={data} refreshKey={refreshKey} />}
        {(tab === 'rooms' || tab === 'room') &&
          (rooms.status === 'loading' ? (
            <Loading what="rooms" />
          ) : rooms.status === 'error' ? (
            <Notice tone="danger" title="Could not load rooms">
              {rooms.error}
            </Notice>
          ) : tab === 'rooms' ? (
            <RoomsTab rooms={rooms.data} openRoom={openRoom} />
          ) : (
            <RoomDetailTab
              data={data}
              rooms={rooms.data}
              roomId={roomId}
              selectRoom={(id) => go('room', id)}
              refreshKey={refreshKey}
            />
          ))}
      </div>
    </div>
  );
}
