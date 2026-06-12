'use client';

import { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';

interface Arena {
  slug: string;
  creator: string;
  created_at: string;
  total_games: number;
  total_volume: number;
  creator_earnings: number;
  last_game_at: string;
  description: string;
  trading_pair: string;
}

interface GameHistory {
  room_id: string;
  player_count: number;
  total_pot: number;
  creator_fee: number;
  winners: { username: string; prize_usdx: number; rank: number }[];
  started_at: string;
  ended_at: string;
  game_hash: string;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || '';

export default function ArenaPage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.slug as string;
  
  const [arena, setArena] = useState<Arena | null>(null);
  const [history, setHistory] = useState<GameHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [user, setUser] = useState<any>(null);
  const [isMobile, setIsMobile] = useState(false);
  
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);
  
  useEffect(() => {
    const fetchUser = async () => {
      try {
        const res = await fetch(`${API_URL}/api/inews/auth/me`, { credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          setUser(data.user || data);
        }
      } catch (err) {
        console.error('Failed to fetch user:', err);
      }
    };
    fetchUser();
  }, []);
  
  useEffect(() => {
    const fetchArena = async () => {
      try {
        const res = await fetch(`${API_URL}/api/trading-arena/arenas/${slug}/history`);
        if (!res.ok) {
          const data = await res.json();
          setError(data.detail || 'Arena not found');
          setLoading(false);
          return;
        }
        
        const data = await res.json();
        setArena(data.arena);
        setHistory(data.history || []);
        setLoading(false);
      } catch (err: any) {
        setError(err.message || 'Failed to load arena');
        setLoading(false);
      }
    };
    
    if (slug) {
      fetchArena();
    }
  }, [slug]);
  
  const createRoomInArena = async () => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/arenas/${slug}/rooms/create`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || 'Failed to create room');
        return;
      }
      
      router.push(`/itrade?room=${data.room_id}`);
    } catch (err: any) {
      setError(err.message);
    }
  };
  
  const formatDate = (dateStr: string) => {
    if (!dateStr) return 'N/A';
    try {
      return new Date(dateStr).toLocaleString();
    } catch {
      return dateStr;
    }
  };

  const containerStyle: React.CSSProperties = {
    minHeight: '100vh',
    background: 'linear-gradient(135deg, #0a0a0f 0%, #0f1419 50%, #0a0a0f 100%)',
    color: '#fff',
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif'
  };

  const headerStyle: React.CSSProperties = {
    padding: isMobile ? '16px' : '20px 32px',
    borderBottom: '1px solid rgba(63, 63, 70, 0.3)',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '12px'
  };

  const mainStyle: React.CSSProperties = {
    padding: isMobile ? '16px' : '32px',
    maxWidth: '1200px',
    margin: '0 auto'
  };

  const cardStyle: React.CSSProperties = {
    background: 'rgba(24, 24, 27, 0.8)',
    border: '1px solid rgba(63, 63, 70, 0.3)',
    borderRadius: '16px',
    padding: isMobile ? '16px' : '24px',
    marginBottom: '24px'
  };

  const buttonPrimaryStyle: React.CSSProperties = {
    padding: '12px 24px',
    background: 'linear-gradient(135deg, #8b5cf6 0%, #d946ef 100%)',
    border: 'none',
    borderRadius: '10px',
    color: '#fff',
    fontWeight: 600,
    fontSize: '14px',
    cursor: 'pointer'
  };

  const buttonSecondaryStyle: React.CSSProperties = {
    padding: '12px 24px',
    background: 'rgba(39, 39, 42, 0.8)',
    border: '1px solid rgba(63, 63, 70, 0.5)',
    borderRadius: '10px',
    color: '#fff',
    fontWeight: 600,
    fontSize: '14px',
    cursor: 'pointer'
  };

  if (loading) {
    return (
      <div style={containerStyle}>
        <div style={{ ...mainStyle, textAlign: 'center', paddingTop: '100px' }}>
          <div style={{ fontSize: '24px', color: '#a78bfa' }}>Loading arena...</div>
        </div>
      </div>
    );
  }

  if (error || !arena) {
    return (
      <div style={containerStyle}>
        <header style={headerStyle}>
          <Link href="/itrade" style={{ textDecoration: 'none' }}>
            <button style={buttonSecondaryStyle}>Back to iTRADE</button>
          </Link>
        </header>
        <div style={{ ...mainStyle, textAlign: 'center', paddingTop: '60px' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>404</div>
          <div style={{ fontSize: '20px', color: '#ef4444', marginBottom: '24px' }}>
            {error || 'Arena not found'}
          </div>
          <Link href="/itrade" style={{ textDecoration: 'none' }}>
            <button style={buttonPrimaryStyle}>Back to Trading Arena</button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div style={containerStyle}>
      <header style={headerStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <Link href="/itrade" style={{ textDecoration: 'none' }}>
            <button style={buttonSecondaryStyle}>Back</button>
          </Link>
          <div>
            <h1 style={{
              fontSize: isMobile ? '24px' : '32px',
              fontWeight: 700,
              background: 'linear-gradient(135deg, #a78bfa 0%, #d946ef 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              margin: 0
            }}>
              {arena.trading_pair}
            </h1>
            <div style={{ fontSize: '14px', color: '#71717a' }}>by {arena.creator}</div>
          </div>
        </div>
        
        {user ? (
          <button style={buttonPrimaryStyle} onClick={createRoomInArena}>
            Play in Arena (5 USDx)
          </button>
        ) : (
          <Link href="/news/auth/login" style={{ textDecoration: 'none' }}>
            <button style={buttonSecondaryStyle}>Login to Play</button>
          </Link>
        )}
      </header>

      <main style={mainStyle}>
        <div style={cardStyle}>
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '16px', marginBottom: '20px' }}>
            <div style={{ textAlign: 'center', padding: '16px', background: 'rgba(39, 39, 42, 0.5)', borderRadius: '10px' }}>
              <div style={{ fontSize: '24px', fontWeight: 700, color: '#22c55e' }}>{arena.total_games}</div>
              <div style={{ fontSize: '13px', color: '#71717a' }}>Total Games</div>
            </div>
            <div style={{ textAlign: 'center', padding: '16px', background: 'rgba(39, 39, 42, 0.5)', borderRadius: '10px' }}>
              <div style={{ fontSize: '24px', fontWeight: 700, color: '#22c55e' }}>${arena.total_volume.toFixed(0)}</div>
              <div style={{ fontSize: '13px', color: '#71717a' }}>Total Volume</div>
            </div>
            <div style={{ textAlign: 'center', padding: '16px', background: 'rgba(39, 39, 42, 0.5)', borderRadius: '10px' }}>
              <div style={{ fontSize: '24px', fontWeight: 700, color: '#a78bfa' }}>${arena.creator_earnings.toFixed(2)}</div>
              <div style={{ fontSize: '13px', color: '#71717a' }}>Creator Earnings</div>
            </div>
            <div style={{ textAlign: 'center', padding: '16px', background: 'rgba(39, 39, 42, 0.5)', borderRadius: '10px' }}>
              <div style={{ fontSize: '24px', fontWeight: 700, color: '#fbbf24' }}>5%</div>
              <div style={{ fontSize: '13px', color: '#71717a' }}>Creator Fee</div>
            </div>
          </div>
          
          {arena.description && (
            <p style={{ color: '#a1a1aa', lineHeight: 1.6, margin: 0 }}>
              {arena.description}
            </p>
          )}
        </div>

        <div style={cardStyle}>
          <h2 style={{ fontSize: '20px', fontWeight: 600, marginBottom: '20px' }}>Game History</h2>
          
          {history.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: '#71717a' }}>
              <div style={{ fontSize: '48px', marginBottom: '16px', opacity: 0.5 }}>🎮</div>
              <div>No games played in this arena yet. Be the first!</div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {history.map((game, i) => (
                <div key={game.room_id || i} style={{
                  padding: '16px',
                  background: 'rgba(39, 39, 42, 0.5)',
                  borderRadius: '10px',
                  border: '1px solid rgba(63, 63, 70, 0.3)'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ fontWeight: 600, marginBottom: '4px' }}>Room #{game.room_id}</div>
                      <div style={{ fontSize: '13px', color: '#71717a' }}>
                        {game.player_count} players | Pot: ${game.total_pot.toFixed(2)} USDx
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '13px', color: '#a78bfa', fontWeight: 600 }}>
                        Creator Fee: ${game.creator_fee.toFixed(2)}
                      </div>
                      <div style={{ fontSize: '12px', color: '#71717a' }}>
                        {formatDate(game.ended_at)}
                      </div>
                    </div>
                  </div>
                  
                  {game.winners && game.winners.length > 0 && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {game.winners.slice(0, 3).map((winner, j) => (
                        <div key={j} style={{
                          padding: '6px 12px',
                          background: j === 0 ? 'rgba(251, 191, 36, 0.2)' : j === 1 ? 'rgba(156, 163, 175, 0.2)' : 'rgba(180, 83, 9, 0.2)',
                          borderRadius: '6px',
                          fontSize: '12px'
                        }}>
                          <span style={{ color: j === 0 ? '#fbbf24' : j === 1 ? '#9ca3af' : '#b45309' }}>
                            #{winner.rank}
                          </span>
                          <span style={{ marginLeft: '6px', color: '#fff' }}>{winner.username}</span>
                          <span style={{ marginLeft: '6px', color: '#22c55e' }}>${(winner.prize_usdx || 0).toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  
                  {game.game_hash && (
                    <div style={{
                      marginTop: '12px',
                      padding: '8px',
                      background: 'rgba(168, 85, 247, 0.1)',
                      borderRadius: '6px',
                      fontSize: '11px',
                      color: '#a855f7',
                      fontFamily: 'monospace',
                      wordBreak: 'break-all'
                    }}>
                      Hash: {game.game_hash}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
