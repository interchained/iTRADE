'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

interface PlatformStats {
  total_games: number;
  total_volume: number;
  total_prize_pool: number;
  treasury_revenue: number;
  creator_fees_paid: number;
  unique_players: number;
  active_rooms: number;
  active_arenas: number;
  games_today: number;
  volume_today: number;
  live_players: number;
}

interface GameHistory {
  room_id: string;
  arena_slug: string;
  total_pot: number;
  player_count: number;
  ended_at: string;
  winners: any[];
  treasury_amount: number;
  creator_fee: number;
}

interface Arena {
  slug: string;
  creator: string;
  created_at: string;
  total_games: number;
  total_volume: number;
  creator_earnings: number;
  is_active: boolean;
}

interface Settings {
  entry_fee: number;
  creator_fee_percent: number;
  treasury_percent: number;
  max_players: number;
  max_bots: number;
  game_duration: number;
  prize_distribution: string;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || '';

export default function ITradeAdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>('');
  const [success, setSuccess] = useState<string>('');
  
  const [stats, setStats] = useState<PlatformStats | null>(null);
  const [games, setGames] = useState<GameHistory[]>([]);
  const [arenas, setArenas] = useState<Arena[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  
  const [activeTab, setActiveTab] = useState<'overview' | 'games' | 'arenas' | 'settings' | 'players'>('overview');
  const [playerSearch, setPlayerSearch] = useState('');
  const [playerStats, setPlayerStats] = useState<any>(null);
  const [searchingPlayer, setSearchingPlayer] = useState(false);
  
  const [editSettings, setEditSettings] = useState<Partial<Settings>>({});
  const [savingSettings, setSavingSettings] = useState(false);

  const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return {
      'Content-Type': 'application/json',
      'Authorization': token ? `Bearer ${token}` : ''
    };
  };

  const fetchAdminData = useCallback(async () => {
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        router.push('/login');
        return;
      }

      const userRes = await fetch(`${API_URL}/api/inews/auth/me`, { headers: getAuthHeaders() });
      if (!userRes.ok) {
        router.push('/login');
        return;
      }

      const userData = await userRes.json();
      const userInfo = userData.user || userData;
      setUser(userInfo);

      if (!['super_admin', 'admin'].includes(userInfo.role)) {
        router.push('/itrade');
        return;
      }

      const [statsRes, gamesRes, arenasRes, settingsRes] = await Promise.all([
        fetch(`${API_URL}/api/trading-arena/admin/stats`, { headers: getAuthHeaders() }),
        fetch(`${API_URL}/api/trading-arena/admin/games?limit=100`, { headers: getAuthHeaders() }),
        fetch(`${API_URL}/api/trading-arena/admin/arenas`, { headers: getAuthHeaders() }),
        fetch(`${API_URL}/api/trading-arena/admin/settings`, { headers: getAuthHeaders() })
      ]);

      if (statsRes.ok) {
        const data = await statsRes.json();
        setStats(data.stats);
      }
      if (gamesRes.ok) {
        const data = await gamesRes.json();
        setGames(data.games || []);
      }
      if (arenasRes.ok) {
        const data = await arenasRes.json();
        setArenas(data.arenas || []);
      }
      if (settingsRes.ok) {
        const data = await settingsRes.json();
        setSettings(data.settings);
        setEditSettings(data.settings);
      }

      setLoading(false);
    } catch (err) {
      console.error('Error fetching admin data:', err);
      setError('Failed to load admin data');
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    fetchAdminData();
  }, [fetchAdminData]);

  const toggleArena = async (slug: string, currentStatus: boolean) => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/admin/arenas/${slug}/toggle?is_active=${!currentStatus}`, {
        method: 'POST',
        headers: getAuthHeaders()
      });

      if (res.ok) {
        setArenas(prev => prev.map(a => 
          a.slug === slug ? { ...a, is_active: !currentStatus } : a
        ));
        setSuccess(`Arena ${slug} ${!currentStatus ? 'enabled' : 'disabled'}`);
        setTimeout(() => setSuccess(''), 3000);
      }
    } catch (err) {
      setError('Failed to toggle arena');
      setTimeout(() => setError(''), 3000);
    }
  };

  const searchPlayer = async () => {
    if (!playerSearch.trim()) return;
    
    setSearchingPlayer(true);
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/admin/player/${playerSearch}`, {
        headers: getAuthHeaders()
      });

      if (res.ok) {
        const data = await res.json();
        setPlayerStats(data.stats);
      } else {
        setError('Player not found');
        setTimeout(() => setError(''), 3000);
      }
    } catch (err) {
      setError('Failed to search player');
      setTimeout(() => setError(''), 3000);
    }
    setSearchingPlayer(false);
  };

  const saveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/admin/settings`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(editSettings)
      });

      if (res.ok) {
        setSuccess('Settings saved successfully');
        setSettings(editSettings as Settings);
        setTimeout(() => setSuccess(''), 3000);
      } else {
        setError('Failed to save settings');
        setTimeout(() => setError(''), 3000);
      }
    } catch (err) {
      setError('Failed to save settings');
      setTimeout(() => setError(''), 3000);
    }
    setSavingSettings(false);
  };

  if (loading) {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #0a0a0f 0%, #1a1a2e 50%, #0a0a0f 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}>
        <div style={{
          fontSize: '1.5rem',
          color: '#a855f7',
          fontFamily: 'monospace'
        }}>
          LOADING ADMIN TERMINAL...
        </div>
      </div>
    );
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: 'linear-gradient(135deg, #0a0a0f 0%, #1a1a2e 50%, #0a0a0f 100%)',
      padding: '1rem'
    }}>
      <div style={{ maxWidth: '1800px', margin: '0 auto' }}>
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '1.5rem',
          padding: '1rem',
          background: 'linear-gradient(135deg, rgba(168, 85, 247, 0.1), rgba(139, 92, 246, 0.05))',
          border: '1px solid rgba(168, 85, 247, 0.3)',
          borderRadius: '8px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <Link href="/itrade" style={{ color: '#a855f7', textDecoration: 'none', fontSize: '0.9rem' }}>
              ← Back to iTRADE
            </Link>
            <h1 style={{
              fontSize: '1.5rem',
              fontWeight: 700,
              color: '#fff',
              fontFamily: 'monospace',
              margin: 0
            }}>
              iTRADE ADMIN TERMINAL
            </h1>
          </div>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            color: '#22c55e',
            fontFamily: 'monospace',
            fontSize: '0.85rem'
          }}>
            <span style={{
              width: '8px',
              height: '8px',
              background: '#22c55e',
              borderRadius: '50%',
              animation: 'pulse 2s infinite'
            }}></span>
            SYSTEM ONLINE
          </div>
        </div>

        {error && (
          <div style={{
            padding: '1rem',
            marginBottom: '1rem',
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            borderRadius: '8px',
            color: '#ef4444',
            fontFamily: 'monospace'
          }}>
            ERROR: {error}
          </div>
        )}

        {success && (
          <div style={{
            padding: '1rem',
            marginBottom: '1rem',
            background: 'rgba(34, 197, 94, 0.1)',
            border: '1px solid rgba(34, 197, 94, 0.3)',
            borderRadius: '8px',
            color: '#22c55e',
            fontFamily: 'monospace'
          }}>
            SUCCESS: {success}
          </div>
        )}

        <div style={{
          display: 'flex',
          gap: '0.5rem',
          marginBottom: '1.5rem',
          flexWrap: 'wrap'
        }}>
          {(['overview', 'games', 'arenas', 'settings', 'players'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              style={{
                padding: '0.75rem 1.5rem',
                background: activeTab === tab 
                  ? 'linear-gradient(135deg, #a855f7 0%, #8b5cf6 100%)' 
                  : 'rgba(30, 30, 40, 0.8)',
                border: activeTab === tab 
                  ? '1px solid #a855f7' 
                  : '1px solid rgba(168, 85, 247, 0.2)',
                borderRadius: '6px',
                color: '#fff',
                fontFamily: 'monospace',
                fontSize: '0.9rem',
                fontWeight: activeTab === tab ? 700 : 400,
                cursor: 'pointer',
                textTransform: 'uppercase'
              }}
            >
              {tab}
            </button>
          ))}
        </div>

        {activeTab === 'overview' && stats && (
          <div>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: '1rem',
              marginBottom: '1.5rem'
            }}>
              <StatCard label="Total Games" value={stats.total_games.toLocaleString()} color="#a855f7" />
              <StatCard label="Total Volume" value={`$${stats.total_volume.toFixed(2)}`} color="#22c55e" />
              <StatCard label="Treasury Revenue" value={`$${stats.treasury_revenue.toFixed(2)}`} color="#eab308" />
              <StatCard label="Creator Fees Paid" value={`$${stats.creator_fees_paid.toFixed(2)}`} color="#ec4899" />
              <StatCard label="Unique Players" value={stats.unique_players.toLocaleString()} color="#3b82f6" />
              <StatCard label="Active Arenas" value={stats.active_arenas.toLocaleString()} color="#06b6d4" />
              <StatCard label="Active Rooms" value={stats.active_rooms.toLocaleString()} color="#8b5cf6" />
              <StatCard label="Live Players" value={(stats.live_players || 0).toLocaleString()} color="#ef4444" />
              <StatCard label="Games Today" value={stats.games_today.toLocaleString()} color="#f97316" />
              <StatCard label="Volume Today" value={`$${stats.volume_today.toFixed(2)}`} color="#10b981" />
            </div>

            <div style={{
              background: 'rgba(30, 30, 40, 0.8)',
              border: '1px solid rgba(168, 85, 247, 0.2)',
              borderRadius: '8px',
              padding: '1.5rem'
            }}>
              <h3 style={{ color: '#a855f7', fontFamily: 'monospace', marginBottom: '1rem' }}>
                REVENUE BREAKDOWN
              </h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '2rem' }}>
                <div>
                  <div style={{ color: '#888', fontSize: '0.85rem', marginBottom: '0.5rem' }}>Prizes Distributed</div>
                  <div style={{ color: '#22c55e', fontSize: '1.5rem', fontWeight: 700, fontFamily: 'monospace' }}>
                    ${stats.total_prize_pool.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div style={{ color: '#888', fontSize: '0.85rem', marginBottom: '0.5rem' }}>House Edge (35%)</div>
                  <div style={{ color: '#eab308', fontSize: '1.5rem', fontWeight: 700, fontFamily: 'monospace' }}>
                    ${stats.treasury_revenue.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div style={{ color: '#888', fontSize: '0.85rem', marginBottom: '0.5rem' }}>Creator Royalties (5%)</div>
                  <div style={{ color: '#ec4899', fontSize: '1.5rem', fontWeight: 700, fontFamily: 'monospace' }}>
                    ${stats.creator_fees_paid.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'games' && (
          <div style={{
            background: 'rgba(30, 30, 40, 0.8)',
            border: '1px solid rgba(168, 85, 247, 0.2)',
            borderRadius: '8px',
            overflow: 'hidden'
          }}>
            <div style={{
              padding: '1rem',
              borderBottom: '1px solid rgba(168, 85, 247, 0.2)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}>
              <h3 style={{ color: '#a855f7', fontFamily: 'monospace', margin: 0 }}>
                GAME HISTORY ({games.length} games)
              </h3>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'rgba(168, 85, 247, 0.1)' }}>
                    <th style={thStyle}>Room ID</th>
                    <th style={thStyle}>Arena</th>
                    <th style={thStyle}>Pot</th>
                    <th style={thStyle}>Players</th>
                    <th style={thStyle}>Treasury</th>
                    <th style={thStyle}>Creator Fee</th>
                    <th style={thStyle}>Winners</th>
                    <th style={thStyle}>Ended At</th>
                  </tr>
                </thead>
                <tbody>
                  {games.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ ...tdStyle, textAlign: 'center', color: '#888' }}>
                        No games recorded yet
                      </td>
                    </tr>
                  ) : (
                    games.map((game, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid rgba(168, 85, 247, 0.1)' }}>
                        <td style={{ ...tdStyle, fontFamily: 'monospace', fontSize: '0.8rem' }}>
                          {game.room_id?.slice(0, 8)}...
                        </td>
                        <td style={tdStyle}>
                          <Link 
                            href={`/itrade/${game.arena_slug}`}
                            style={{ color: '#a855f7', textDecoration: 'none' }}
                          >
                            {game.arena_slug || 'N/A'}
                          </Link>
                        </td>
                        <td style={{ ...tdStyle, color: '#22c55e' }}>${game.total_pot?.toFixed(2)}</td>
                        <td style={tdStyle}>{game.player_count || 0}</td>
                        <td style={{ ...tdStyle, color: '#eab308' }}>${game.treasury_amount?.toFixed(2)}</td>
                        <td style={{ ...tdStyle, color: '#ec4899' }}>${game.creator_fee?.toFixed(2)}</td>
                        <td style={tdStyle}>
                          {game.winners?.map((w: any, i: number) => (
                            <span key={i} style={{ marginRight: '0.5rem', color: i === 0 ? '#ffd700' : '#888' }}>
                              #{i + 1} {w.username}
                            </span>
                          )).slice(0, 3)}
                        </td>
                        <td style={{ ...tdStyle, fontSize: '0.8rem', color: '#888' }}>
                          {new Date(game.ended_at).toLocaleString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'arenas' && (
          <div style={{
            background: 'rgba(30, 30, 40, 0.8)',
            border: '1px solid rgba(168, 85, 247, 0.2)',
            borderRadius: '8px',
            overflow: 'hidden'
          }}>
            <div style={{
              padding: '1rem',
              borderBottom: '1px solid rgba(168, 85, 247, 0.2)'
            }}>
              <h3 style={{ color: '#a855f7', fontFamily: 'monospace', margin: 0 }}>
                ARENA MANAGEMENT ({arenas.length} arenas)
              </h3>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ background: 'rgba(168, 85, 247, 0.1)' }}>
                    <th style={thStyle}>Slug</th>
                    <th style={thStyle}>Creator</th>
                    <th style={thStyle}>Games</th>
                    <th style={thStyle}>Volume</th>
                    <th style={thStyle}>Earnings</th>
                    <th style={thStyle}>Created</th>
                    <th style={thStyle}>Status</th>
                    <th style={thStyle}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {arenas.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ ...tdStyle, textAlign: 'center', color: '#888' }}>
                        No arenas created yet
                      </td>
                    </tr>
                  ) : (
                    arenas.map((arena, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid rgba(168, 85, 247, 0.1)' }}>
                        <td style={tdStyle}>
                          <Link 
                            href={`/itrade/${arena.slug}`}
                            style={{ color: '#a855f7', textDecoration: 'none', fontWeight: 600 }}
                          >
                            {arena.slug.toUpperCase()}
                          </Link>
                        </td>
                        <td style={tdStyle}>{arena.creator}</td>
                        <td style={tdStyle}>{arena.total_games}</td>
                        <td style={{ ...tdStyle, color: '#22c55e' }}>${arena.total_volume.toFixed(2)}</td>
                        <td style={{ ...tdStyle, color: '#ec4899' }}>${arena.creator_earnings.toFixed(2)}</td>
                        <td style={{ ...tdStyle, fontSize: '0.8rem', color: '#888' }}>
                          {new Date(arena.created_at).toLocaleDateString()}
                        </td>
                        <td style={tdStyle}>
                          <span style={{
                            padding: '0.25rem 0.5rem',
                            borderRadius: '4px',
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            background: arena.is_active ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                            color: arena.is_active ? '#22c55e' : '#ef4444'
                          }}>
                            {arena.is_active ? 'ACTIVE' : 'DISABLED'}
                          </span>
                        </td>
                        <td style={tdStyle}>
                          <button
                            onClick={() => toggleArena(arena.slug, arena.is_active)}
                            style={{
                              padding: '0.4rem 0.75rem',
                              borderRadius: '4px',
                              border: 'none',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              background: arena.is_active ? 'rgba(239, 68, 68, 0.2)' : 'rgba(34, 197, 94, 0.2)',
                              color: arena.is_active ? '#ef4444' : '#22c55e'
                            }}
                          >
                            {arena.is_active ? 'DISABLE' : 'ENABLE'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'settings' && settings && (
          <div style={{
            background: 'rgba(30, 30, 40, 0.8)',
            border: '1px solid rgba(168, 85, 247, 0.2)',
            borderRadius: '8px',
            padding: '1.5rem'
          }}>
            <h3 style={{ color: '#a855f7', fontFamily: 'monospace', marginBottom: '1.5rem' }}>
              PLATFORM SETTINGS
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.5rem' }}>
              <SettingInput
                label="Entry Fee (USDx)"
                value={editSettings.entry_fee || 5}
                onChange={(v) => setEditSettings(prev => ({ ...prev, entry_fee: parseFloat(v) }))}
                type="number"
              />
              <SettingInput
                label="Creator Fee (%)"
                value={editSettings.creator_fee_percent || 5}
                onChange={(v) => setEditSettings(prev => ({ ...prev, creator_fee_percent: parseFloat(v) }))}
                type="number"
              />
              <SettingInput
                label="Treasury/House Edge (%)"
                value={editSettings.treasury_percent || 35}
                onChange={(v) => setEditSettings(prev => ({ ...prev, treasury_percent: parseFloat(v) }))}
                type="number"
              />
              <SettingInput
                label="Max Players"
                value={editSettings.max_players || 40}
                onChange={(v) => setEditSettings(prev => ({ ...prev, max_players: parseInt(v) }))}
                type="number"
              />
              <SettingInput
                label="Max Bots"
                value={editSettings.max_bots || 10}
                onChange={(v) => setEditSettings(prev => ({ ...prev, max_bots: parseInt(v) }))}
                type="number"
              />
              <SettingInput
                label="Game Duration (seconds)"
                value={editSettings.game_duration || 120}
                onChange={(v) => setEditSettings(prev => ({ ...prev, game_duration: parseInt(v) }))}
                type="number"
              />
              <div style={{ gridColumn: 'span 2' }}>
                <SettingInput
                  label="Prize Distribution (Top 5, comma-separated %)"
                  value={editSettings.prize_distribution || '30,15,10,5,5'}
                  onChange={(v) => setEditSettings(prev => ({ ...prev, prize_distribution: v }))}
                  type="text"
                />
              </div>
            </div>
            <div style={{ marginTop: '1.5rem', display: 'flex', gap: '1rem' }}>
              <button
                onClick={saveSettings}
                disabled={savingSettings}
                style={{
                  padding: '0.75rem 2rem',
                  background: 'linear-gradient(135deg, #a855f7 0%, #8b5cf6 100%)',
                  border: '1px solid #a855f7',
                  borderRadius: '6px',
                  color: '#fff',
                  fontFamily: 'monospace',
                  fontSize: '0.9rem',
                  fontWeight: 600,
                  cursor: savingSettings ? 'not-allowed' : 'pointer',
                  opacity: savingSettings ? 0.6 : 1
                }}
              >
                {savingSettings ? 'SAVING...' : 'SAVE SETTINGS'}
              </button>
              <button
                onClick={() => setEditSettings(settings)}
                style={{
                  padding: '0.75rem 2rem',
                  background: 'transparent',
                  border: '1px solid rgba(168, 85, 247, 0.3)',
                  borderRadius: '6px',
                  color: '#888',
                  fontFamily: 'monospace',
                  fontSize: '0.9rem',
                  cursor: 'pointer'
                }}
              >
                RESET
              </button>
            </div>
          </div>
        )}

        {activeTab === 'players' && (
          <div style={{
            background: 'rgba(30, 30, 40, 0.8)',
            border: '1px solid rgba(168, 85, 247, 0.2)',
            borderRadius: '8px',
            padding: '1.5rem'
          }}>
            <h3 style={{ color: '#a855f7', fontFamily: 'monospace', marginBottom: '1.5rem' }}>
              PLAYER LOOKUP
            </h3>
            <div style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem' }}>
              <input
                type="text"
                value={playerSearch}
                onChange={(e) => setPlayerSearch(e.target.value)}
                placeholder="Enter username..."
                onKeyDown={(e) => e.key === 'Enter' && searchPlayer()}
                style={{
                  flex: 1,
                  padding: '0.75rem 1rem',
                  background: 'rgba(20, 20, 30, 0.8)',
                  border: '1px solid rgba(168, 85, 247, 0.3)',
                  borderRadius: '6px',
                  color: '#fff',
                  fontFamily: 'monospace',
                  fontSize: '0.9rem'
                }}
              />
              <button
                onClick={searchPlayer}
                disabled={searchingPlayer}
                style={{
                  padding: '0.75rem 1.5rem',
                  background: 'linear-gradient(135deg, #a855f7 0%, #8b5cf6 100%)',
                  border: '1px solid #a855f7',
                  borderRadius: '6px',
                  color: '#fff',
                  fontFamily: 'monospace',
                  fontSize: '0.9rem',
                  fontWeight: 600,
                  cursor: searchingPlayer ? 'not-allowed' : 'pointer',
                  opacity: searchingPlayer ? 0.6 : 1
                }}
              >
                {searchingPlayer ? 'SEARCHING...' : 'SEARCH'}
              </button>
            </div>

            {playerStats && (
              <div style={{
                background: 'rgba(20, 20, 30, 0.8)',
                border: '1px solid rgba(168, 85, 247, 0.2)',
                borderRadius: '8px',
                padding: '1.5rem'
              }}>
                <h4 style={{ color: '#fff', fontFamily: 'monospace', marginBottom: '1rem' }}>
                  Player: <span style={{ color: '#a855f7' }}>{playerStats.username}</span>
                </h4>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1rem' }}>
                  <div>
                    <div style={{ color: '#888', fontSize: '0.8rem' }}>Total Games</div>
                    <div style={{ color: '#fff', fontSize: '1.25rem', fontWeight: 600 }}>{playerStats.total_games}</div>
                  </div>
                  <div>
                    <div style={{ color: '#888', fontSize: '0.8rem' }}>Total Wins</div>
                    <div style={{ color: '#22c55e', fontSize: '1.25rem', fontWeight: 600 }}>{playerStats.total_wins}</div>
                  </div>
                  <div>
                    <div style={{ color: '#888', fontSize: '0.8rem' }}>Total Wagered</div>
                    <div style={{ color: '#fff', fontSize: '1.25rem', fontWeight: 600 }}>${playerStats.total_wagered.toFixed(2)}</div>
                  </div>
                  <div>
                    <div style={{ color: '#888', fontSize: '0.8rem' }}>Total Won</div>
                    <div style={{ color: '#22c55e', fontSize: '1.25rem', fontWeight: 600 }}>${playerStats.total_won.toFixed(2)}</div>
                  </div>
                  <div>
                    <div style={{ color: '#888', fontSize: '0.8rem' }}>Net P&L</div>
                    <div style={{ 
                      color: playerStats.net_profit >= 0 ? '#22c55e' : '#ef4444', 
                      fontSize: '1.25rem', 
                      fontWeight: 600 
                    }}>
                      {playerStats.net_profit >= 0 ? '+' : ''}${playerStats.net_profit.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div style={{ color: '#888', fontSize: '0.8rem' }}>Best Rank</div>
                    <div style={{ color: '#ffd700', fontSize: '1.25rem', fontWeight: 600 }}>
                      #{playerStats.best_rank || 'N/A'}
                    </div>
                  </div>
                </div>

                {playerStats.games.length > 0 && (
                  <div style={{ marginTop: '1.5rem' }}>
                    <h5 style={{ color: '#888', fontFamily: 'monospace', marginBottom: '0.75rem' }}>Recent Games</h5>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      {playerStats.games.map((g: any, i: number) => (
                        <div key={i} style={{
                          padding: '0.5rem 0.75rem',
                          background: 'rgba(168, 85, 247, 0.1)',
                          border: '1px solid rgba(168, 85, 247, 0.2)',
                          borderRadius: '4px',
                          fontSize: '0.75rem',
                          fontFamily: 'monospace'
                        }}>
                          <span style={{ color: '#a855f7' }}>{g.arena_slug}</span>
                          <span style={{ color: '#888', marginLeft: '0.5rem' }}>
                            {new Date(g.ended_at).toLocaleDateString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const thStyle: React.CSSProperties = {
  padding: '0.75rem 1rem',
  textAlign: 'left',
  color: '#a855f7',
  fontFamily: 'monospace',
  fontSize: '0.8rem',
  fontWeight: 600,
  textTransform: 'uppercase'
};

const tdStyle: React.CSSProperties = {
  padding: '0.75rem 1rem',
  color: '#fff',
  fontSize: '0.9rem'
};

function StatCard({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={{
      background: 'rgba(30, 30, 40, 0.8)',
      border: '1px solid rgba(168, 85, 247, 0.2)',
      borderRadius: '8px',
      padding: '1.25rem',
      position: 'relative',
      overflow: 'hidden'
    }}>
      <div style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: '3px',
        background: color
      }} />
      <div style={{ color: '#888', fontSize: '0.8rem', marginBottom: '0.5rem', fontFamily: 'monospace' }}>
        {label}
      </div>
      <div style={{ color: color, fontSize: '1.5rem', fontWeight: 700, fontFamily: 'monospace' }}>
        {value}
      </div>
    </div>
  );
}

function SettingInput({ 
  label, 
  value, 
  onChange, 
  type 
}: { 
  label: string; 
  value: string | number; 
  onChange: (v: string) => void; 
  type: 'text' | 'number';
}) {
  return (
    <div>
      <label style={{ 
        display: 'block', 
        color: '#888', 
        fontSize: '0.85rem', 
        marginBottom: '0.5rem',
        fontFamily: 'monospace'
      }}>
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{
          width: '100%',
          padding: '0.75rem 1rem',
          background: 'rgba(20, 20, 30, 0.8)',
          border: '1px solid rgba(168, 85, 247, 0.3)',
          borderRadius: '6px',
          color: '#fff',
          fontFamily: 'monospace',
          fontSize: '0.9rem'
        }}
      />
    </div>
  );
}
