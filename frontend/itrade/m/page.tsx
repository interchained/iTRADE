'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';

interface Room {
  room_id: string;
  host: string;
  players: Record<string, any>;
  phase: 'lobby' | 'countdown' | 'trading' | 'finished';
  player_count: number;
  max_players: number;
  entry_fee_usdx: number;
  starting_igp: number;
  game_duration_seconds: number;
  current_price: number;
  price_history: { time: number; price: number }[];
  total_pot: number;
  winners: any[];
}

interface LimitOrder {
  id: string;
  action: 'buy' | 'sell';
  amount: number;
  limit_price: number;
  status: string;
  created_at: string;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || '';

export default function ITradeMobilePage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [usdxBalance, setUsdxBalance] = useState<number>(0);
  const [view, setView] = useState<'lobby' | 'room' | 'game'>('lobby');
  const [rooms, setRooms] = useState<any[]>([]);
  const [currentRoom, setCurrentRoom] = useState<Room | null>(null);
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [playerState, setPlayerState] = useState<any>(null);
  const [countdown, setCountdown] = useState<number>(0);
  const [timeRemaining, setTimeRemaining] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [activePanel, setActivePanel] = useState<'chart' | 'trade' | 'orders' | 'rank'>('chart');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [tradeAction, setTradeAction] = useState<'buy' | 'sell'>('buy');
  const [tradeAmount, setTradeAmount] = useState<string>('');
  const [limitPrice, setLimitPrice] = useState<string>('');
  const [limitOrders, setLimitOrders] = useState<LimitOrder[]>([]);
  const [priceChange, setPriceChange] = useState<number>(0);
  const [lastPrice, setLastPrice] = useState<number>(0);
  
  const pollingRef = useRef<NodeJS.Timeout | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<any>(null);
  const seriesRef = useRef<any>(null);

  const getAuthHeaders = () => {
    const token = localStorage.getItem('token');
    return {
      'Content-Type': 'application/json',
      'Authorization': token ? `Bearer ${token}` : ''
    };
  };

  const fetchUserData = useCallback(async () => {
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        setLoading(false);
        return;
      }
      const [userRes, balanceRes] = await Promise.all([
        fetch(`${API_URL}/api/inews/auth/me`, { headers: getAuthHeaders() }),
        fetch(`${API_URL}/api/inews/wallet/balance`, { headers: getAuthHeaders() })
      ]);
      if (userRes.ok) {
        const userData = await userRes.json();
        console.log('[iTRADE] User data from API:', userData);
        setUser(userData.user || userData);
      }
      if (balanceRes.ok) {
        const balanceData = await balanceRes.json();
        setUsdxBalance(balanceData.balance?.available || 0);
      }
      setLoading(false);
    } catch (err) {
      console.error('Error:', err);
      setLoading(false);
    }
  }, []);

  const fetchRooms = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/rooms`, { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        setRooms(data.rooms || []);
      }
    } catch (err) {
      console.error('Error fetching rooms:', err);
    }
  }, []);

  const fetchBalance = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/inews/wallet/balance`, { headers: getAuthHeaders() });
      if (res.ok) {
        const data = await res.json();
        setUsdxBalance(data.balance?.available || 0);
      }
    } catch (err) {
      console.error('Error:', err);
    }
  }, []);

  const fetchOrders = useCallback(async (roomId: string) => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/rooms/${roomId}/orders`, {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        setLimitOrders(data.orders || []);
      }
    } catch (err) {
      console.error('Error fetching orders:', err);
    }
  }, []);

  useEffect(() => {
    fetchUserData();
  }, [fetchUserData]);

  useEffect(() => {
    if (view === 'lobby' && user) {
      fetchRooms();
      fetchBalance();
      const interval = setInterval(() => {
        fetchRooms();
        fetchBalance();
      }, 3000);
      return () => clearInterval(interval);
    }
  }, [view, fetchRooms, fetchBalance, user]);

  const pollRoomState = useCallback(async (roomId: string) => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/rooms/${roomId}/state`, {
        headers: getAuthHeaders()
      });
      if (!res.ok) return;
      const data = await res.json();
      
      if (currentRoom?.current_price && data.room.current_price) {
        setPriceChange(data.room.current_price - currentRoom.current_price);
        setLastPrice(currentRoom.current_price);
      }
      
      setCurrentRoom(data.room);
      if (data.room.phase === 'trading' || data.room.phase === 'finished') {
        setView('game');
        fetchOrders(roomId);
      }
      if (data.leaderboard) setLeaderboard(data.leaderboard);
      if (data.remaining !== undefined) setTimeRemaining(data.remaining);
      if (data.countdown !== undefined) setCountdown(data.countdown);
      
      const username = user?.username || user?.name;
      if (username && data.room.players[username]) {
        setPlayerState(data.room.players[username]);
      }
    } catch (err) {
      console.error('Poll error:', err);
    }
  }, [user, fetchOrders, currentRoom?.current_price]);

  const startPolling = useCallback((roomId: string) => {
    pollRoomState(roomId);
    const interval = setInterval(() => pollRoomState(roomId), 1000);
    pollingRef.current = interval;
  }, [pollRoomState]);

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  useEffect(() => {
    const shouldShowChart = view === 'game' && currentRoom && 
      (currentRoom.phase === 'trading' || currentRoom.phase === 'finished') && activePanel === 'chart';
    
    if (!shouldShowChart) {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
        seriesRef.current = null;
      }
      return;
    }

    const initChart = async () => {
      if (!chartRef.current || chartInstanceRef.current) return;

      const LightweightCharts = await import('lightweight-charts');
      if (!chartRef.current) return;

      chartRef.current.innerHTML = '';

      const chart = LightweightCharts.createChart(chartRef.current, {
        layout: {
          background: { type: LightweightCharts.ColorType.Solid, color: '#0a0a0f' },
          textColor: '#71717a',
          fontFamily: "'SF Mono', 'Fira Code', monospace",
        },
        width: chartRef.current.clientWidth || 350,
        height: 220,
        grid: {
          vertLines: { color: 'rgba(34, 197, 94, 0.05)' },
          horzLines: { color: 'rgba(34, 197, 94, 0.05)' },
        },
        rightPriceScale: {
          borderColor: 'rgba(34, 197, 94, 0.2)',
          scaleMargins: { top: 0.1, bottom: 0.1 },
        },
        timeScale: {
          borderColor: 'rgba(34, 197, 94, 0.2)',
          timeVisible: true,
          secondsVisible: true,
          barSpacing: 0.5,
          minBarSpacing: 0.1,
          rightOffset: 0,
          fixLeftEdge: true,
          fixRightEdge: true,
        },
        crosshair: {
          mode: LightweightCharts.CrosshairMode.Normal,
          vertLine: { color: 'rgba(34, 197, 94, 0.4)', width: 1, style: 2 },
          horzLine: { color: 'rgba(34, 197, 94, 0.4)', width: 1, style: 2 },
        },
      });

      const series = chart.addSeries(LightweightCharts.AreaSeries, {
        lineColor: '#22c55e',
        lineWidth: 2,
        topColor: 'rgba(34, 197, 94, 0.4)',
        bottomColor: 'rgba(34, 197, 94, 0.0)',
        crosshairMarkerRadius: 6,
        crosshairMarkerBorderColor: '#22c55e',
        crosshairMarkerBackgroundColor: '#0a0a0f',
      });

      seriesRef.current = series;

      if (currentRoom.price_history && currentRoom.price_history.length > 0) {
        const data = currentRoom.price_history.map((p: any, i: number) => ({
          time: (Math.floor(Date.now() / 1000) - currentRoom.price_history.length + i) as any,
          value: p.price || p,
        }));
        series.setData(data);
        chart.timeScale().fitContent();
      }

      chartInstanceRef.current = chart;

      const handleResize = () => {
        if (chartRef.current && chartInstanceRef.current) {
          chartInstanceRef.current.applyOptions({ width: chartRef.current.clientWidth });
        }
      };

      window.addEventListener('resize', handleResize);
      return () => window.removeEventListener('resize', handleResize);
    };

    initChart();

    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
        seriesRef.current = null;
      }
    };
  }, [view, currentRoom?.phase, activePanel]);

  useEffect(() => {
    if (currentRoom?.price_history && seriesRef.current) {
      const data = currentRoom.price_history.map((p: any, i: number) => ({
        time: (Math.floor(Date.now() / 1000) - currentRoom.price_history.length + i) as any,
        value: p.price || p,
      }));
      seriesRef.current.setData(data);
    }
  }, [currentRoom?.price_history]);

  const createRoom = async () => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/rooms/create`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({})
      });
      if (res.ok) {
        const data = await res.json();
        setCurrentRoom(data.room);
        setView('room');
        startPolling(data.room.room_id);
      }
    } catch (err) {
      console.error('Error creating room:', err);
    }
  };

  const joinRoom = async (roomId: string) => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/rooms/${roomId}/join`, {
        method: 'POST',
        headers: getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        setCurrentRoom(data.room);
        setView('room');
        startPolling(roomId);
      }
    } catch (err) {
      console.error('Error joining room:', err);
    }
  };

  const startGame = async () => {
    if (!currentRoom) return;
    try {
      await fetch(`${API_URL}/api/trading-arena/rooms/${currentRoom.room_id}/start`, {
        method: 'POST',
        headers: getAuthHeaders()
      });
    } catch (err) {
      console.error('Error starting game:', err);
    }
  };

  const executeTrade = async () => {
    if (!currentRoom || !tradeAmount) return;
    
    const amount = parseFloat(tradeAmount);
    if (isNaN(amount) || amount <= 0) return;

    try {
      if (orderType === 'market') {
        const res = await fetch(`${API_URL}/api/trading-arena/rooms/${currentRoom.room_id}/trade`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({ action: tradeAction, amount })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.player) setPlayerState(data.player);
          setTradeAmount('');
        }
      } else {
        const price = parseFloat(limitPrice);
        if (isNaN(price) || price <= 0) return;
        
        const res = await fetch(`${API_URL}/api/trading-arena/orders/place`, {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            room_id: currentRoom.room_id,
            action: tradeAction,
            amount,
            limit_price: price
          })
        });
        if (res.ok) {
          const data = await res.json();
          if (data.player) setPlayerState(data.player);
          setTradeAmount('');
          setLimitPrice('');
          fetchOrders(currentRoom.room_id);
        }
      }
    } catch (err) {
      console.error('Trade error:', err);
    }
  };

  const cancelOrder = async (orderId: string) => {
    if (!currentRoom) return;
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/orders/cancel`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ room_id: currentRoom.room_id, order_id: orderId })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.player) setPlayerState(data.player);
        fetchOrders(currentRoom.room_id);
      }
    } catch (err) {
      console.error('Error cancelling order:', err);
    }
  };

  const leaveRoom = async () => {
    stopPolling();
    setCurrentRoom(null);
    setPlayerState(null);
    setView('lobby');
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  if (loading) {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'linear-gradient(180deg, #0a0a0f 0%, #0f1419 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{
            width: '48px',
            height: '48px',
            border: '3px solid rgba(34, 197, 94, 0.2)',
            borderTopColor: '#22c55e',
            borderRadius: '50%',
            animation: 'spin 1s linear infinite',
            margin: '0 auto 16px'
          }} />
          <div style={{ color: '#22c55e', fontFamily: 'monospace', fontSize: '12px', letterSpacing: '2px' }}>
            LOADING TERMINAL...
          </div>
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!user) {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'linear-gradient(180deg, #0a0a0f 0%, #0f1419 100%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px'
      }}>
        <div style={{
          width: '80px',
          height: '80px',
          background: 'linear-gradient(135deg, rgba(34, 197, 94, 0.2), rgba(34, 197, 94, 0.05))',
          borderRadius: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: '24px',
          border: '1px solid rgba(34, 197, 94, 0.3)',
          boxShadow: '0 0 40px rgba(34, 197, 94, 0.2)'
        }}>
          <span style={{ fontSize: '36px' }}>📈</span>
        </div>
        <h1 style={{
          color: '#fff',
          fontSize: '28px',
          fontWeight: 700,
          marginBottom: '8px',
          fontFamily: "'SF Pro Display', system-ui, sans-serif",
          letterSpacing: '-0.5px'
        }}>
          iTRADE
        </h1>
        <p style={{
          color: '#22c55e',
          fontSize: '11px',
          fontFamily: 'monospace',
          letterSpacing: '3px',
          marginBottom: '40px',
          textTransform: 'uppercase'
        }}>
          TRADING TERMINAL v3.0
        </p>
        <button
          onClick={() => router.push('/login')}
          style={{
            width: '100%',
            maxWidth: '280px',
            padding: '16px',
            background: 'linear-gradient(135deg, #22c55e, #16a34a)',
            border: 'none',
            borderRadius: '12px',
            color: '#000',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
            fontFamily: 'monospace',
            letterSpacing: '1px',
            boxShadow: '0 0 30px rgba(34, 197, 94, 0.4)'
          }}
        >
          ACCESS TERMINAL
        </button>
      </div>
    );
  }

  if (view === 'lobby') {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'linear-gradient(180deg, #0a0a0f 0%, #0f1419 100%)',
        color: '#fff',
        fontFamily: "'SF Pro Display', system-ui, sans-serif"
      }}>
        <div style={{
          padding: '16px',
          borderBottom: '1px solid rgba(34, 197, 94, 0.1)',
          background: 'rgba(0, 0, 0, 0.5)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '11px', color: '#22c55e', fontFamily: 'monospace', letterSpacing: '2px', marginBottom: '4px' }}>
                BLOOMBERG TERMINAL 3.0
              </div>
              <div style={{ fontSize: '20px', fontWeight: 700, letterSpacing: '-0.5px' }}>iTRADE</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '2px' }}>BALANCE</div>
              <div style={{ fontSize: '18px', fontWeight: 700, color: '#22c55e', fontFamily: 'monospace' }}>
                ${usdxBalance.toFixed(2)}
              </div>
            </div>
          </div>
        </div>

        <div style={{ padding: '16px' }}>
          <div style={{
            background: 'rgba(34, 197, 94, 0.05)',
            border: '1px solid rgba(34, 197, 94, 0.2)',
            borderRadius: '12px',
            padding: '16px',
            marginBottom: '20px'
          }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px', textAlign: 'center' }}>
              <div>
                <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '4px' }}>ENTRY FEE</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: '#fbbf24' }}>5 USDx</div>
              </div>
              <div>
                <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '4px' }}>DURATION</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: '#3b82f6' }}>5 MIN</div>
              </div>
              <div>
                <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '4px' }}>PLAYERS</div>
                <div style={{ fontSize: '16px', fontWeight: 700, color: '#22c55e' }}>2-40</div>
              </div>
            </div>
          </div>

          <button
            onClick={createRoom}
            style={{
              width: '100%',
              padding: '16px',
              background: 'linear-gradient(135deg, #22c55e, #16a34a)',
              border: 'none',
              borderRadius: '12px',
              color: '#000',
              fontSize: '14px',
              fontWeight: 700,
              cursor: 'pointer',
              fontFamily: 'monospace',
              letterSpacing: '1px',
              marginBottom: '20px',
              boxShadow: '0 0 30px rgba(34, 197, 94, 0.3)'
            }}
          >
            CREATE TRADING ROOM
          </button>

          <div style={{ marginBottom: '12px' }}>
            <div style={{ 
              fontSize: '11px', 
              color: '#22c55e', 
              fontFamily: 'monospace', 
              letterSpacing: '2px',
              marginBottom: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px'
            }}>
              <span style={{ width: '8px', height: '8px', background: '#22c55e', borderRadius: '50%', animation: 'pulse 2s infinite' }} />
              LIVE ROOMS
            </div>
            <style>{`@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }`}</style>
          </div>

          {rooms.length === 0 ? (
            <div style={{
              padding: '40px 20px',
              textAlign: 'center',
              background: 'rgba(10, 10, 15, 0.8)',
              border: '1px solid rgba(34, 197, 94, 0.1)',
              borderRadius: '12px'
            }}>
              <div style={{ fontSize: '32px', marginBottom: '12px', opacity: 0.5 }}>📊</div>
              <div style={{ color: '#71717a', fontSize: '13px', fontFamily: 'monospace' }}>NO ACTIVE SESSIONS</div>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: '10px' }}>
              {rooms.filter(room => room && room.room_id && room.phase).map(room => (
                <div
                  key={room.room_id}
                  onClick={() => room.phase === 'lobby' && joinRoom(room.room_id)}
                  style={{
                    padding: '14px',
                    background: 'rgba(10, 10, 15, 0.8)',
                    border: '1px solid rgba(34, 197, 94, 0.15)',
                    borderRadius: '12px',
                    cursor: room.phase === 'lobby' ? 'pointer' : 'default',
                    opacity: room.phase === 'lobby' ? 1 : 0.6
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <div style={{ fontWeight: 600, fontSize: '14px' }}>ROOM #{(room.room_id || '').slice(-6).toUpperCase()}</div>
                    <div style={{
                      padding: '4px 8px',
                      borderRadius: '6px',
                      fontSize: '10px',
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      background: room.phase === 'lobby' ? 'rgba(34, 197, 94, 0.15)' : 
                                  room.phase === 'trading' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                      color: room.phase === 'lobby' ? '#22c55e' : 
                             room.phase === 'trading' ? '#3b82f6' : '#ef4444'
                    }}>
                      {(room.phase || 'UNKNOWN').toUpperCase()}
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#71717a', fontFamily: 'monospace' }}>
                    <span>HOST: {room.host || 'Unknown'}</span>
                    <span>{room.player_count || 0}/{room.max_players || 40} TRADERS</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (view === 'room' && currentRoom) {
    const username = user?.username || user?.name || '';
    const isHost = currentRoom.host?.toLowerCase() === username?.toLowerCase();
    
    console.log('[iTRADE Debug] username:', username, 'host:', currentRoom.host, 'isHost:', isHost);
    
    return (
      <div style={{
        minHeight: '100vh',
        background: 'linear-gradient(180deg, #0a0a0f 0%, #0f1419 100%)',
        color: '#fff',
        fontFamily: "'SF Pro Display', system-ui, sans-serif"
      }}>
        <div style={{
          padding: '16px',
          borderBottom: '1px solid rgba(34, 197, 94, 0.1)',
          background: 'rgba(0, 0, 0, 0.5)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button onClick={leaveRoom} style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: '14px', cursor: 'pointer' }}>
              ← EXIT
            </button>
            <div style={{ fontSize: '11px', color: '#22c55e', fontFamily: 'monospace', letterSpacing: '2px' }}>
              ROOM #{currentRoom.room_id.slice(-6).toUpperCase()}
            </div>
            <div style={{ width: '50px' }} />
          </div>
        </div>

        <div style={{ padding: '24px', textAlign: 'center' }}>
          <div style={{ 
            fontSize: '10px', 
            color: '#52525b', 
            fontFamily: 'monospace', 
            marginBottom: '16px',
            padding: '8px',
            background: 'rgba(0,0,0,0.3)',
            borderRadius: '8px'
          }}>
            You: {username} | Host: {currentRoom.host} | {isHost ? '✓ HOST' : '○ GUEST'}
          </div>
          
          {currentRoom.phase === 'countdown' ? (
            <div>
              <div style={{ fontSize: '11px', color: '#fbbf24', fontFamily: 'monospace', letterSpacing: '2px', marginBottom: '16px' }}>
                TRADING STARTS IN
              </div>
              <div style={{
                fontSize: '72px',
                fontWeight: 700,
                color: '#22c55e',
                fontFamily: 'monospace',
                textShadow: '0 0 40px rgba(34, 197, 94, 0.5)'
              }}>
                {countdown}
              </div>
            </div>
          ) : (
            <>
              <div style={{ fontSize: '11px', color: '#71717a', fontFamily: 'monospace', letterSpacing: '2px', marginBottom: '20px' }}>
                WAITING FOR TRADERS
              </div>
              <div style={{
                width: '120px',
                height: '120px',
                margin: '0 auto 24px',
                border: '3px solid rgba(34, 197, 94, 0.2)',
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(34, 197, 94, 0.05)'
              }}>
                <div>
                  <div style={{ fontSize: '36px', fontWeight: 700, color: '#22c55e' }}>{currentRoom.player_count}</div>
                  <div style={{ fontSize: '11px', color: '#71717a', fontFamily: 'monospace' }}>/{currentRoom.max_players}</div>
                </div>
              </div>
            </>
          )}

          <div style={{
            background: 'rgba(10, 10, 15, 0.8)',
            border: '1px solid rgba(34, 197, 94, 0.1)',
            borderRadius: '12px',
            padding: '16px',
            marginBottom: '24px'
          }}>
            <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '12px' }}>CONNECTED TRADERS</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}>
              {Object.keys(currentRoom.players).map(player => (
                <div
                  key={player}
                  style={{
                    padding: '6px 12px',
                    background: player === currentRoom.host ? 'rgba(34, 197, 94, 0.2)' : 'rgba(255, 255, 255, 0.05)',
                    borderRadius: '20px',
                    fontSize: '12px',
                    border: player === currentRoom.host ? '1px solid rgba(34, 197, 94, 0.4)' : '1px solid rgba(255, 255, 255, 0.1)'
                  }}
                >
                  {player === currentRoom.host && '👑 '}{player}
                </div>
              ))}
            </div>
          </div>

          {isHost && currentRoom.phase === 'lobby' && (
            <div>
              <button
                onClick={startGame}
                style={{
                  width: '100%',
                  padding: '18px',
                  background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                  border: 'none',
                  borderRadius: '12px',
                  color: '#000',
                  fontSize: '15px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'monospace',
                  letterSpacing: '1px',
                  boxShadow: '0 0 40px rgba(34, 197, 94, 0.5)',
                  marginBottom: '12px'
                }}
              >
                🚀 LAUNCH TRADING SESSION
              </button>
              {currentRoom.player_count < 2 && (
                <div style={{
                  textAlign: 'center',
                  fontSize: '11px',
                  color: '#fbbf24',
                  fontFamily: 'monospace'
                }}>
                  ⚠️ Bots will auto-fill remaining slots
                </div>
              )}
            </div>
          )}

          {!isHost && currentRoom.phase === 'lobby' && (
            <div style={{
              padding: '16px',
              background: 'rgba(59, 130, 246, 0.1)',
              border: '1px solid rgba(59, 130, 246, 0.2)',
              borderRadius: '12px',
              textAlign: 'center'
            }}>
              <div style={{ fontSize: '12px', color: '#3b82f6', fontFamily: 'monospace' }}>
                ⏳ WAITING FOR HOST TO START...
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (view === 'game' && currentRoom) {
    const currentPrice = currentRoom.current_price || 100;
    const priceUp = priceChange >= 0;

    return (
      <div style={{
        minHeight: '100vh',
        background: '#0a0a0f',
        color: '#fff',
        fontFamily: "'SF Pro Display', system-ui, sans-serif",
        display: 'flex',
        flexDirection: 'column'
      }}>
        <div style={{
          padding: '12px 16px',
          background: 'rgba(0, 0, 0, 0.8)',
          borderBottom: '1px solid rgba(34, 197, 94, 0.1)'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '8px',
                height: '8px',
                background: currentRoom.phase === 'trading' ? '#22c55e' : '#ef4444',
                borderRadius: '50%',
                boxShadow: currentRoom.phase === 'trading' ? '0 0 10px #22c55e' : '0 0 10px #ef4444'
              }} />
              <div>
                <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace' }}>SYNTHETIC ASSET</div>
                <div style={{ fontSize: '16px', fontWeight: 700 }}>SYN/IGP</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace' }}>TIME</div>
              <div style={{
                fontSize: '18px',
                fontWeight: 700,
                fontFamily: 'monospace',
                color: timeRemaining < 60 ? '#ef4444' : '#22c55e'
              }}>
                {formatTime(timeRemaining)}
              </div>
            </div>
          </div>
        </div>

        <div style={{
          padding: '16px',
          background: 'linear-gradient(180deg, rgba(0, 0, 0, 0.5), transparent)',
          textAlign: 'center'
        }}>
          <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '4px' }}>LAST PRICE</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px' }}>
            <span style={{
              fontSize: '36px',
              fontWeight: 700,
              fontFamily: 'monospace',
              color: priceUp ? '#22c55e' : '#ef4444',
              textShadow: priceUp ? '0 0 30px rgba(34, 197, 94, 0.4)' : '0 0 30px rgba(239, 68, 68, 0.4)'
            }}>
              ${currentPrice.toFixed(2)}
            </span>
            <span style={{
              padding: '4px 8px',
              borderRadius: '6px',
              fontSize: '12px',
              fontFamily: 'monospace',
              fontWeight: 700,
              background: priceUp ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
              color: priceUp ? '#22c55e' : '#ef4444'
            }}>
              {priceUp ? '▲' : '▼'} {Math.abs(priceChange).toFixed(2)}
            </span>
          </div>
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: '0 16px 100px' }}>
          {activePanel === 'chart' && (
            <div>
              <div style={{
                background: 'rgba(10, 10, 15, 0.8)',
                border: '1px solid rgba(34, 197, 94, 0.1)',
                borderRadius: '12px',
                padding: '12px',
                marginBottom: '16px'
              }}>
                <div ref={chartRef} style={{ width: '100%', height: '220px' }} />
              </div>
              
              {playerState && (
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '10px'
                }}>
                  <div style={{
                    background: 'rgba(10, 10, 15, 0.8)',
                    border: '1px solid rgba(34, 197, 94, 0.1)',
                    borderRadius: '10px',
                    padding: '12px'
                  }}>
                    <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '4px' }}>IGP BALANCE</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#22c55e', fontFamily: 'monospace' }}>
                      {playerState.igp_balance?.toFixed(0) || 0}
                    </div>
                  </div>
                  <div style={{
                    background: 'rgba(10, 10, 15, 0.8)',
                    border: '1px solid rgba(34, 197, 94, 0.1)',
                    borderRadius: '10px',
                    padding: '12px'
                  }}>
                    <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '4px' }}>HOLDINGS</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, color: '#3b82f6', fontFamily: 'monospace' }}>
                      {playerState.asset_holdings?.toFixed(4) || 0}
                    </div>
                  </div>
                  <div style={{
                    background: 'rgba(10, 10, 15, 0.8)',
                    border: '1px solid rgba(34, 197, 94, 0.1)',
                    borderRadius: '10px',
                    padding: '12px'
                  }}>
                    <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '4px' }}>PORTFOLIO</div>
                    <div style={{ fontSize: '18px', fontWeight: 700, fontFamily: 'monospace' }}>
                      ${playerState.portfolio_value?.toFixed(2) || 0}
                    </div>
                  </div>
                  <div style={{
                    background: 'rgba(10, 10, 15, 0.8)',
                    border: `1px solid ${(playerState.pnl || 0) >= 0 ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
                    borderRadius: '10px',
                    padding: '12px'
                  }}>
                    <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '4px' }}>P&L</div>
                    <div style={{
                      fontSize: '18px',
                      fontWeight: 700,
                      fontFamily: 'monospace',
                      color: (playerState.pnl || 0) >= 0 ? '#22c55e' : '#ef4444'
                    }}>
                      {(playerState.pnl || 0) >= 0 ? '+' : ''}{playerState.pnl?.toFixed(2) || 0}%
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activePanel === 'trade' && (
            <div>
              <div style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '8px',
                marginBottom: '16px'
              }}>
                <button
                  onClick={() => setOrderType('market')}
                  style={{
                    padding: '12px',
                    background: orderType === 'market' ? 'rgba(34, 197, 94, 0.15)' : 'rgba(255, 255, 255, 0.05)',
                    border: `1px solid ${orderType === 'market' ? 'rgba(34, 197, 94, 0.4)' : 'rgba(255, 255, 255, 0.1)'}`,
                    borderRadius: '10px',
                    color: orderType === 'market' ? '#22c55e' : '#71717a',
                    fontSize: '12px',
                    fontWeight: 700,
                    fontFamily: 'monospace',
                    cursor: 'pointer'
                  }}
                >
                  MARKET
                </button>
                <button
                  onClick={() => setOrderType('limit')}
                  style={{
                    padding: '12px',
                    background: orderType === 'limit' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(255, 255, 255, 0.05)',
                    border: `1px solid ${orderType === 'limit' ? 'rgba(59, 130, 246, 0.4)' : 'rgba(255, 255, 255, 0.1)'}`,
                    borderRadius: '10px',
                    color: orderType === 'limit' ? '#3b82f6' : '#71717a',
                    fontSize: '12px',
                    fontWeight: 700,
                    fontFamily: 'monospace',
                    cursor: 'pointer'
                  }}
                >
                  LIMIT
                </button>
              </div>

              <div style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '8px',
                marginBottom: '16px'
              }}>
                <button
                  onClick={() => setTradeAction('buy')}
                  style={{
                    padding: '14px',
                    background: tradeAction === 'buy' ? 'linear-gradient(135deg, #22c55e, #16a34a)' : 'rgba(34, 197, 94, 0.1)',
                    border: 'none',
                    borderRadius: '10px',
                    color: tradeAction === 'buy' ? '#000' : '#22c55e',
                    fontSize: '14px',
                    fontWeight: 700,
                    fontFamily: 'monospace',
                    cursor: 'pointer'
                  }}
                >
                  BUY
                </button>
                <button
                  onClick={() => setTradeAction('sell')}
                  style={{
                    padding: '14px',
                    background: tradeAction === 'sell' ? 'linear-gradient(135deg, #ef4444, #dc2626)' : 'rgba(239, 68, 68, 0.1)',
                    border: 'none',
                    borderRadius: '10px',
                    color: tradeAction === 'sell' ? '#fff' : '#ef4444',
                    fontSize: '14px',
                    fontWeight: 700,
                    fontFamily: 'monospace',
                    cursor: 'pointer'
                  }}
                >
                  SELL
                </button>
              </div>

              <div style={{
                background: 'rgba(10, 10, 15, 0.8)',
                border: '1px solid rgba(34, 197, 94, 0.1)',
                borderRadius: '12px',
                padding: '16px',
                marginBottom: '16px'
              }}>
                <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '8px' }}>
                  {tradeAction === 'buy' ? 'AMOUNT (IGP)' : 'AMOUNT (ASSETS)'}
                </div>
                <input
                  type="number"
                  value={tradeAmount}
                  onChange={(e) => setTradeAmount(e.target.value)}
                  placeholder="0.00"
                  style={{
                    width: '100%',
                    padding: '12px',
                    background: 'rgba(0, 0, 0, 0.5)',
                    border: '1px solid rgba(34, 197, 94, 0.2)',
                    borderRadius: '8px',
                    color: '#fff',
                    fontSize: '20px',
                    fontFamily: 'monospace',
                    outline: 'none'
                  }}
                />
                
                {playerState && (
                  <div style={{ display: 'flex', gap: '8px', marginTop: '12px' }}>
                    {[25, 50, 75, 100].map(pct => (
                      <button
                        key={pct}
                        onClick={() => {
                          if (tradeAction === 'buy') {
                            setTradeAmount(((playerState.igp_balance || 0) * pct / 100).toFixed(0));
                          } else {
                            setTradeAmount(((playerState.asset_holdings || 0) * pct / 100).toFixed(4));
                          }
                        }}
                        style={{
                          flex: 1,
                          padding: '8px',
                          background: 'rgba(34, 197, 94, 0.1)',
                          border: '1px solid rgba(34, 197, 94, 0.2)',
                          borderRadius: '6px',
                          color: '#22c55e',
                          fontSize: '11px',
                          fontFamily: 'monospace',
                          cursor: 'pointer'
                        }}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {orderType === 'limit' && (
                <div style={{
                  background: 'rgba(10, 10, 15, 0.8)',
                  border: '1px solid rgba(59, 130, 246, 0.2)',
                  borderRadius: '12px',
                  padding: '16px',
                  marginBottom: '16px'
                }}>
                  <div style={{ fontSize: '10px', color: '#71717a', fontFamily: 'monospace', marginBottom: '8px' }}>
                    LIMIT PRICE
                  </div>
                  <input
                    type="number"
                    value={limitPrice}
                    onChange={(e) => setLimitPrice(e.target.value)}
                    placeholder={currentPrice.toFixed(2)}
                    style={{
                      width: '100%',
                      padding: '12px',
                      background: 'rgba(0, 0, 0, 0.5)',
                      border: '1px solid rgba(59, 130, 246, 0.2)',
                      borderRadius: '8px',
                      color: '#fff',
                      fontSize: '20px',
                      fontFamily: 'monospace',
                      outline: 'none'
                    }}
                  />
                  <div style={{ fontSize: '11px', color: '#71717a', marginTop: '8px', fontFamily: 'monospace' }}>
                    Current: ${currentPrice.toFixed(2)}
                  </div>
                </div>
              )}

              <button
                onClick={executeTrade}
                disabled={!tradeAmount || (orderType === 'limit' && !limitPrice)}
                style={{
                  width: '100%',
                  padding: '16px',
                  background: tradeAction === 'buy' 
                    ? 'linear-gradient(135deg, #22c55e, #16a34a)' 
                    : 'linear-gradient(135deg, #ef4444, #dc2626)',
                  border: 'none',
                  borderRadius: '12px',
                  color: tradeAction === 'buy' ? '#000' : '#fff',
                  fontSize: '14px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'monospace',
                  letterSpacing: '1px',
                  opacity: (!tradeAmount || (orderType === 'limit' && !limitPrice)) ? 0.5 : 1,
                  boxShadow: tradeAction === 'buy' 
                    ? '0 0 30px rgba(34, 197, 94, 0.3)' 
                    : '0 0 30px rgba(239, 68, 68, 0.3)'
                }}
              >
                {orderType === 'market' ? 'EXECUTE ' : 'PLACE '}{tradeAction.toUpperCase()} ORDER
              </button>
            </div>
          )}

          {activePanel === 'orders' && (
            <div>
              <div style={{ fontSize: '11px', color: '#22c55e', fontFamily: 'monospace', letterSpacing: '2px', marginBottom: '16px' }}>
                OPEN ORDERS
              </div>
              {limitOrders.length === 0 ? (
                <div style={{
                  padding: '40px',
                  textAlign: 'center',
                  background: 'rgba(10, 10, 15, 0.8)',
                  border: '1px solid rgba(34, 197, 94, 0.1)',
                  borderRadius: '12px'
                }}>
                  <div style={{ fontSize: '32px', marginBottom: '12px', opacity: 0.5 }}>📋</div>
                  <div style={{ color: '#71717a', fontSize: '12px', fontFamily: 'monospace' }}>NO PENDING ORDERS</div>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: '10px' }}>
                  {limitOrders.map(order => (
                    <div
                      key={order.id}
                      style={{
                        padding: '14px',
                        background: 'rgba(10, 10, 15, 0.8)',
                        border: `1px solid ${order.action === 'buy' ? 'rgba(34, 197, 94, 0.2)' : 'rgba(239, 68, 68, 0.2)'}`,
                        borderRadius: '12px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            background: order.action === 'buy' ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                            color: order.action === 'buy' ? '#22c55e' : '#ef4444',
                            fontWeight: 700,
                            fontSize: '11px',
                            fontFamily: 'monospace'
                          }}>
                            {order.action.toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontSize: '14px', fontWeight: 600, fontFamily: 'monospace' }}>
                              @ ${order.limit_price.toFixed(2)}
                            </div>
                            <div style={{ fontSize: '11px', color: '#71717a', fontFamily: 'monospace' }}>
                              {order.amount.toFixed(order.action === 'buy' ? 0 : 4)} {order.action === 'buy' ? 'IGP' : 'UNITS'}
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => cancelOrder(order.id)}
                          style={{
                            padding: '8px 12px',
                            background: 'rgba(239, 68, 68, 0.1)',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            borderRadius: '8px',
                            color: '#ef4444',
                            fontSize: '11px',
                            fontWeight: 600,
                            fontFamily: 'monospace',
                            cursor: 'pointer'
                          }}
                        >
                          CANCEL
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activePanel === 'rank' && (
            <div>
              <div style={{ fontSize: '11px', color: '#22c55e', fontFamily: 'monospace', letterSpacing: '2px', marginBottom: '16px' }}>
                LEADERBOARD
              </div>
              <div style={{ display: 'grid', gap: '8px' }}>
                {leaderboard.map((entry, idx) => {
                  const isMe = entry.username === (user?.username || user?.name);
                  return (
                    <div
                      key={entry.username}
                      style={{
                        padding: '12px 14px',
                        background: isMe ? 'rgba(34, 197, 94, 0.1)' : 'rgba(10, 10, 15, 0.8)',
                        border: `1px solid ${isMe ? 'rgba(34, 197, 94, 0.3)' : 'rgba(34, 197, 94, 0.1)'}`,
                        borderRadius: '10px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px'
                      }}
                    >
                      <div style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '8px',
                        background: idx === 0 ? 'linear-gradient(135deg, #fbbf24, #f59e0b)' :
                                   idx === 1 ? 'linear-gradient(135deg, #94a3b8, #64748b)' :
                                   idx === 2 ? 'linear-gradient(135deg, #cd7f32, #a0522d)' :
                                   'rgba(255, 255, 255, 0.1)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '12px',
                        fontWeight: 700,
                        fontFamily: 'monospace',
                        color: idx < 3 ? '#000' : '#71717a'
                      }}>
                        {idx + 1}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: '13px', fontWeight: 600 }}>{entry.username}</div>
                        <div style={{ fontSize: '11px', color: '#71717a', fontFamily: 'monospace' }}>
                          ${entry.portfolio_value?.toFixed(2) || 0}
                        </div>
                      </div>
                      <div style={{
                        fontSize: '13px',
                        fontWeight: 700,
                        fontFamily: 'monospace',
                        color: (entry.pnl || 0) >= 0 ? '#22c55e' : '#ef4444'
                      }}>
                        {(entry.pnl || 0) >= 0 ? '+' : ''}{entry.pnl?.toFixed(2) || 0}%
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          background: 'rgba(10, 10, 15, 0.95)',
          borderTop: '1px solid rgba(34, 197, 94, 0.1)',
          padding: '8px 16px',
          paddingBottom: 'max(8px, env(safe-area-inset-bottom))'
        }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px' }}>
            {[
              { id: 'chart', icon: '📊', label: 'CHART' },
              { id: 'trade', icon: '⚡', label: 'TRADE' },
              { id: 'orders', icon: '📋', label: 'ORDERS' },
              { id: 'rank', icon: '🏆', label: 'RANK' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActivePanel(tab.id as any)}
                style={{
                  padding: '10px 8px',
                  background: activePanel === tab.id ? 'rgba(34, 197, 94, 0.15)' : 'transparent',
                  border: 'none',
                  borderRadius: '10px',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <span style={{ fontSize: '18px' }}>{tab.icon}</span>
                <span style={{
                  fontSize: '9px',
                  fontFamily: 'monospace',
                  letterSpacing: '0.5px',
                  color: activePanel === tab.id ? '#22c55e' : '#71717a'
                }}>
                  {tab.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return null;
}