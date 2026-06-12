"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import MobileBottomNav from "../news/components/MobileBottomNav";

interface Player {
  username: string;
  igp_balance: number;
  asset_holdings: number;
  portfolio_value: number;
  pnl: number;
  pnl_percent: number;
  rank: number;
}

interface Room {
  room_id: string;
  host: string;
  players: Record<string, any>;
  phase: "lobby" | "countdown" | "trading" | "finished";
  player_count: number;
  max_players: number;
  entry_fee_usdx: number;
  starting_igp: number;
  game_duration_seconds: number;
  current_price: number;
  price_history: { time: number; price: number }[];
  total_pot: number;
  winners: any[];
  arena_slug?: string;
  trading_pair?: string;
}

interface LeaderboardEntry {
  username: string;
  igp_balance: number;
  asset_holdings: number;
  portfolio_value: number;
  pnl: number;
  pnl_percent: number;
  rank: number;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";

export default function ITradePage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [usdxBalance, setUsdxBalance] = useState<number>(0);
  const [view, setView] = useState<"lobby" | "room" | "game" | "spectate">(
    "lobby",
  );
  const [currentRoom, setCurrentRoom] = useState<Room | null>(null);
  const [isHost, setIsHost] = useState<boolean>(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [playerState, setPlayerState] = useState<any>(null);
  const [countdown, setCountdown] = useState<number>(0);
  const [timeRemaining, setTimeRemaining] = useState<number>(0);
  const [tradeAmount, setTradeAmount] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>("");
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [showLeaveConfirm, setShowLeaveConfirm] = useState<boolean>(false);
  const [liveGames, setLiveGames] = useState<any[]>([]);
  const [openLobbies, setOpenLobbies] = useState<any[]>([]);
  const [spectatingRoom, setSpectatingRoom] = useState<string | null>(null);
  const [spectatorData, setSpectatorData] = useState<any>(null);

  const [arenas, setArenas] = useState<any[]>([]);
  const [myArenas, setMyArenas] = useState<any[]>([]);
  const [showCreateArena, setShowCreateArena] = useState<boolean>(false);
  const [arenaSlug, setArenaSlug] = useState<string>("");
  const [arenaDescription, setArenaDescription] = useState<string>("");
  const [arenaError, setArenaError] = useState<string>("");
  const [creatingArena, setCreatingArena] = useState<boolean>(false);
  const [showShareCard, setShowShareCard] = useState<boolean>(false);
  const shareCardRef = useRef<HTMLDivElement>(null);
  const [tradeMode, setTradeMode] = useState<"buy" | "sell">("buy");

  const wsRef = useRef<WebSocket | null>(null);
  const liveGamesRef = useRef<NodeJS.Timeout | null>(null);
  const pollingRef = useRef<NodeJS.Timeout | null>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<any>(null);
  const seriesRef = useRef<any>(null);
  const effectsCanvasRef = useRef<HTMLCanvasElement>(null);

  // Epic chart state
  const [priceVelocity, setPriceVelocity] = useState<number>(0);
  const [priceTrend, setPriceTrend] = useState<"up" | "down" | "neutral">(
    "neutral",
  );
  const [lastPriceChange, setLastPriceChange] = useState<number>(0);
  const [pulseEffect, setPulseEffect] = useState<boolean>(false);
  const [bigMoveAlert, setBigMoveAlert] = useState<string | null>(null);
  const prevPriceRef = useRef<number>(100);

  // PnL Hype & Celebration state
  const [hypeLevel, setHypeLevel] = useState<number>(0); // 0-100 hype meter
  const [celebration, setCelebration] = useState<string | null>(null);
  const [pnlStreak, setPnlStreak] = useState<number>(0);
  const [lastPnl, setLastPnl] = useState<number>(0);
  const prevPortfolioRef = useRef<number>(10000);

  const getAuthHeaders = () => {
    const token = localStorage.getItem("token");
    return {
      "Content-Type": "application/json",
      Authorization: token ? `Bearer ${token}` : "",
    };
  };

  const fetchUserData = useCallback(async () => {
    try {
      const [userRes, balanceRes] = await Promise.all([
        fetch(`${API_URL}/api/inews/auth/me`, { credentials: "include" }),
        fetch(`${API_URL}/api/inews/wallet/balance`, {
          credentials: "include",
        }),
      ]);

      if (!userRes.ok) {
        setLoading(false);
        return;
      }

      const userData = await userRes.json();
      setUser(userData.user || userData);

      if (balanceRes.ok) {
        const balanceData = await balanceRes.json();
        setUsdxBalance(balanceData.balance?.available || 0);
      }

      setLoading(false);
    } catch (err) {
      console.error("Error fetching user data:", err);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUserData();
  }, [fetchUserData]);

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener("resize", checkMobile);
    return () => window.removeEventListener("resize", checkMobile);
  }, []);

  const fetchBalance = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/inews/wallet/balance`, {
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        setUsdxBalance(data.balance?.available || 0);
      }
    } catch (err) {
      console.error("Error fetching balance:", err);
    }
  }, []);

  const fetchLiveGames = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/live-games`);
      if (res.ok) {
        const data = await res.json();
        const newGames = data.games || [];
        setLiveGames((prev) => {
          return newGames.map((game: any) => {
            const existing = prev.find((g: any) => g.room_id === game.room_id);
            if (
              existing &&
              game.time_remaining === 0 &&
              existing.time_remaining > 0 &&
              game.phase === "trading"
            ) {
              return {
                ...game,
                time_remaining: Math.max(0, existing.time_remaining - 2),
              };
            }
            return game;
          });
        });
      }
    } catch (err) {
      console.error("Error fetching live games:", err);
    }
  }, []);

  const fetchArenas = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/arenas`);
      if (res.ok) {
        const data = await res.json();
        setArenas(data.arenas || []);
      }
    } catch (err) {
      console.error("Failed to fetch arenas:", err);
    }
  }, []);

  const fetchOpenLobbies = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/rooms`);
      if (res.ok) {
        const data = await res.json();
        setOpenLobbies(data.rooms || []);
      }
    } catch (err) {
      console.error("Failed to fetch open lobbies:", err);
    }
  }, []);

  const fetchSpectatorData = useCallback(async (roomId: string) => {
    try {
      const res = await fetch(
        `${API_URL}/api/trading-arena/spectate/${roomId}`,
      );
      if (res.ok) {
        const data = await res.json();
        setSpectatorData((prev: any) => {
          if (
            prev &&
            data.time_remaining === 0 &&
            prev.time_remaining > 0 &&
            data.phase === "trading"
          ) {
            return {
              ...data,
              time_remaining: Math.max(0, prev.time_remaining - 1),
            };
          }
          return data;
        });
      } else {
        setSpectatingRoom(null);
        setSpectatorData(null);
      }
    } catch (err) {
      console.error("Error fetching spectator data:", err);
    }
  }, []);

  useEffect(() => {
    if (view === "lobby") {
      fetchBalance();
      fetchLiveGames();
      fetchOpenLobbies();
      fetchArenas();
      if (user) fetchMyArenas();

      const pollInterval =
        liveGames.length > 0 || openLobbies.length > 0 ? 1500 : 5000;
      const interval = setInterval(() => {
        fetchBalance();
        fetchLiveGames();
        fetchOpenLobbies();
      }, pollInterval);
      return () => clearInterval(interval);
    }
  }, [
    view,
    fetchBalance,
    fetchLiveGames,
    fetchOpenLobbies,
    fetchArenas,
    liveGames.length,
    openLobbies.length,
    user,
  ]);

  useEffect(() => {
    if (spectatingRoom) {
      fetchSpectatorData(spectatingRoom);
      const interval = setInterval(
        () => fetchSpectatorData(spectatingRoom),
        1000,
      );
      return () => clearInterval(interval);
    }
  }, [spectatingRoom, fetchSpectatorData]);

  useEffect(() => {
    if (view === "room" || view === "game") {
      const balanceInterval = setInterval(fetchBalance, 3000);
      return () => clearInterval(balanceInterval);
    }
  }, [view, fetchBalance]);

  useEffect(() => {
    const shouldShowChart =
      view === "game" &&
      currentRoom &&
      (currentRoom.phase === "trading" || currentRoom.phase === "finished");

    if (!shouldShowChart) {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
        seriesRef.current = null;
      }
      return;
    }

    const initChart = async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));

      if (!chartRef.current || chartInstanceRef.current) return;

      const LightweightCharts = await import("lightweight-charts");

      if (!chartRef.current) return;

      chartRef.current.innerHTML = "";

      // Epic Cinema Chart - Wall Street 2029 Edition (Zoomed Out Professional)
      const chartHeight = isMobile ? 320 : 480;

      const chart = LightweightCharts.createChart(chartRef.current, {
        layout: {
          background: {
            type: LightweightCharts.ColorType.Solid,
            color: "#050508",
          },
          textColor: "#71717a",
          fontFamily: "'SF Mono', 'Fira Code', 'Monaco', 'Consolas', monospace",
        },
        grid: {
          vertLines: { color: "rgba(139, 92, 246, 0.06)" },
          horzLines: { color: "rgba(139, 92, 246, 0.06)" },
        },
        width: chartRef.current.clientWidth || 600,
        height: chartHeight,
        timeScale: {
          timeVisible: true,
          secondsVisible: true,
          borderColor: "rgba(139, 92, 246, 0.2)",
          barSpacing: isMobile ? 0.5 : 0.2,
          minBarSpacing: isMobile ? 0.1 : 0.05,
          rightOffset: 0,
          fixLeftEdge: true,
          fixRightEdge: true,
        },
        rightPriceScale: {
          borderColor: "rgba(139, 92, 246, 0.2)",
          scaleMargins: { top: 0.15, bottom: 0.15 },
        },
        crosshair: {
          mode: LightweightCharts.CrosshairMode.Normal,
          vertLine: {
            color: "rgba(168, 85, 247, 0.6)",
            width: 1,
            style: 0,
            labelBackgroundColor: "#8b5cf6",
          },
          horzLine: {
            color: "rgba(168, 85, 247, 0.6)",
            width: 1,
            style: 0,
            labelBackgroundColor: "#8b5cf6",
          },
        },
        handleScale: { mouseWheel: true, pinch: true },
        handleScroll: { mouseWheel: true, pressedMouseMove: true },
      });

      // Determine trend from price history
      const prices = currentRoom.price_history?.map((p: any) => p.price) || [];
      const isUpTrend =
        prices.length > 1 ? prices[prices.length - 1] >= prices[0] : true;
      const trendColor = isUpTrend ? "#22c55e" : "#ef4444";
      const trendColorLight = isUpTrend
        ? "rgba(34, 197, 94, 0.5)"
        : "rgba(239, 68, 68, 0.5)";
      const trendColorFade = isUpTrend
        ? "rgba(34, 197, 94, 0.0)"
        : "rgba(239, 68, 68, 0.0)";

      const series = chart.addSeries(LightweightCharts.AreaSeries, {
        lineColor: trendColor,
        lineWidth: 3,
        topColor: trendColorLight,
        bottomColor: trendColorFade,
        crosshairMarkerRadius: 8,
        crosshairMarkerBorderColor: trendColor,
        crosshairMarkerBackgroundColor: "#050508",
        crosshairMarkerBorderWidth: 2,
        priceLineVisible: true,
        priceLineColor: trendColor,
        priceLineWidth: 2,
        lastValueVisible: true,
      });

      if (currentRoom.price_history && currentRoom.price_history.length > 0) {
        const startTime =
          Math.floor(Date.now() / 1000) - currentRoom.price_history.length;
        const data = currentRoom.price_history.map((p: any, i: number) => ({
          time: (startTime + i) as any,
          value: p.price,
        }));
        series.setData(data);
        chart.timeScale().fitContent();
      }

      chartInstanceRef.current = chart;
      seriesRef.current = series;

      const handleResize = () => {
        if (chartRef.current && chartInstanceRef.current) {
          chartInstanceRef.current.applyOptions({
            width: chartRef.current.clientWidth,
          });
        }
      };
      window.addEventListener("resize", handleResize);

      return () => {
        window.removeEventListener("resize", handleResize);
      };
    };

    initChart();

    return () => {
      if (chartInstanceRef.current) {
        chartInstanceRef.current.remove();
        chartInstanceRef.current = null;
        seriesRef.current = null;
      }
    };
  }, [view, currentRoom?.phase]);


  useEffect(() => {
    if (
      currentRoom?.price_history &&
      seriesRef.current &&
      chartInstanceRef.current
    ) {
      const prices = currentRoom.price_history.map((p: any) => p.price);
      const startTime = Math.floor(Date.now() / 1000) - prices.length;
      const data = currentRoom.price_history.map((p: any, i: number) => ({
        time: (startTime + i) as any,
        value: p.price,
      }));
      seriesRef.current.setData(data);

      // Calculate momentum and trend
      if (prices.length > 1) {
        const currentPrice = prices[prices.length - 1];
        const prevPrice = prevPriceRef.current;
        const change = currentPrice - prevPrice;
        const changePercent = (change / prevPrice) * 100;

        // Update velocity (smoothed)
        setPriceVelocity((prev) => prev * 0.7 + changePercent * 0.3);
        setLastPriceChange(change);

        // Determine trend from last 10 prices
        const recentPrices = prices.slice(-10);
        const avgRecent =
          recentPrices.reduce((a: number, b: number) => a + b, 0) /
          recentPrices.length;
        const newTrend =
          currentPrice > avgRecent
            ? "up"
            : currentPrice < avgRecent
              ? "down"
              : "neutral";
        setPriceTrend(newTrend);

        // Big move detection (>2% change)
        if (Math.abs(changePercent) > 2) {
          setPulseEffect(true);
          setBigMoveAlert(changePercent > 0 ? "PUMP!" : "DUMP!");
          setTimeout(() => {
            setPulseEffect(false);
            setBigMoveAlert(null);
          }, 1500);
        }

        // Update chart colors based on trend
        const trendColor =
          newTrend === "up"
            ? "#22c55e"
            : newTrend === "down"
              ? "#ef4444"
              : "#a855f7";
        const trendColorLight =
          newTrend === "up"
            ? "rgba(34, 197, 94, 0.5)"
            : newTrend === "down"
              ? "rgba(239, 68, 68, 0.5)"
              : "rgba(168, 85, 247, 0.5)";

        seriesRef.current.applyOptions({
          lineColor: trendColor,
          topColor: trendColorLight,
          crosshairMarkerBorderColor: trendColor,
          priceLineColor: trendColor,
        });

        prevPriceRef.current = currentPrice;
      }
    }
  }, [currentRoom?.price_history]);

  // Track PnL and update hype meter
  useEffect(() => {
    if (!playerState || !currentRoom?.current_price) return;

    const portfolioValue =
      (playerState.igp_balance || 0) +
      (playerState.asset_holdings || 0) * Number(currentRoom.current_price);
    const pnl = portfolioValue - 10000;
    const pnlChange = pnl - lastPnl;

    // Update hype level based on PnL velocity
    if (pnlChange > 0) {
      setHypeLevel((prev) => Math.min(100, prev + Math.abs(pnlChange) / 50));
      setPnlStreak((prev) => Math.max(0, prev + 1));
    } else if (pnlChange < 0) {
      setHypeLevel((prev) => Math.max(0, prev - Math.abs(pnlChange) / 100));
      setPnlStreak((prev) => Math.min(0, prev - 1));
    }

    // Celebration triggers
    if (pnl > 1000 && lastPnl <= 1000) {
      setCelebration("ON FIRE! +$1000");
      setTimeout(() => setCelebration(null), 2500);
    } else if (pnl > 500 && lastPnl <= 500) {
      setCelebration("PRINTING MONEY! +$500");
      setTimeout(() => setCelebration(null), 2500);
    } else if (pnl > 100 && lastPnl <= 100) {
      setCelebration("NICE GAINS! +$100");
      setTimeout(() => setCelebration(null), 2000);
    } else if (pnlStreak >= 5 && pnlChange > 0) {
      setCelebration("HOT STREAK!");
      setTimeout(() => setCelebration(null), 2000);
    }

    setLastPnl(pnl);
    prevPortfolioRef.current = portfolioValue;

    // Decay hype over time
    const decayInterval = setInterval(() => {
      setHypeLevel((prev) => Math.max(0, prev - 0.5));
    }, 1000);

    return () => clearInterval(decayInterval);
  }, [playerState, currentRoom?.current_price, lastPnl, pnlStreak]);

  const pollRoomState = useCallback(async (roomId: string) => {
    try {
      const res = await fetch(
        `${API_URL}/api/trading-arena/rooms/${roomId}/state`,
        {
          credentials: "include",
        },
      );
      if (!res.ok) return;
      const data = await res.json();

      setCurrentRoom(data.room);
      if (
        data.room.phase === "countdown" ||
        data.room.phase === "trading" ||
        data.room.phase === "finished"
      ) {
        setView("game");
      }
      if (data.leaderboard) {
        setLeaderboard(data.leaderboard);
      }
      if (data.remaining !== undefined) {
        setTimeRemaining(data.remaining);
      }
      if (data.countdown !== undefined) {
        setCountdown(data.countdown);
      }
    } catch (err) {
      console.error("[iTRADE] Poll error:", err);
    }
  }, []);

  const startPolling = useCallback(
    (roomId: string) => {
      console.log("[iTRADE] Starting polling for room:", roomId);
      pollRoomState(roomId);
      const interval = setInterval(() => pollRoomState(roomId), 500);
      pollingRef.current = interval;
    },
    [pollRoomState],
  );

  const stopPolling = useCallback(() => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
  }, []);

  const connectWebSocket = useCallback(
    (roomId: string) => {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}/api/trading-arena/ws/${roomId}`;
      console.log("[iTRADE] Connecting WebSocket to:", wsUrl);

      try {
        const ws = new WebSocket(wsUrl);
        let wsConnected = false;

        ws.onopen = () => {
          console.log("[iTRADE] WebSocket connected");
          wsConnected = true;
          stopPolling();
        };

        ws.onmessage = (event) => {
          const message = JSON.parse(event.data);

          switch (message.type) {
            case "connected":
            case "room_update":
              setCurrentRoom(message.data);
              if (
                message.data.phase === "trading" ||
                message.data.phase === "finished"
              ) {
                setView("game");
              }
              break;
            case "countdown":
              setCountdown(message.data.seconds);
              break;
            case "price_update":
              setCurrentRoom((prev) =>
                prev
                  ? {
                      ...prev,
                      current_price: message.data.price,
                      price_history: message.data.price_history,
                    }
                  : null,
              );
              setLeaderboard(message.data.leaderboard || []);
              setTimeRemaining(message.data.remaining);
              break;
            case "trade":
              break;
            case "game_end":
              setCurrentRoom((prev) =>
                prev
                  ? {
                      ...prev,
                      phase: "finished",
                      winners: message.data.winners,
                    }
                  : null,
              );
              setLeaderboard(message.data.leaderboard || []);
              break;
          }
        };

        ws.onerror = () => {
          console.log("[iTRADE] WebSocket error, falling back to polling");
          if (!wsConnected) {
            startPolling(roomId);
          }
        };

        ws.onclose = () => {
          console.log("[iTRADE] WebSocket disconnected");
          if (currentRoom && view !== "lobby") {
            startPolling(roomId);
          }
        };

        wsRef.current = ws;

        setTimeout(() => {
          if (!wsConnected) {
            console.log("[iTRADE] WebSocket timeout, using polling");
            startPolling(roomId);
          }
        }, 3000);
      } catch (err) {
        console.log("[iTRADE] WebSocket not available, using polling");
        startPolling(roomId);
      }
    },
    [startPolling, stopPolling, currentRoom, view],
  );

  const fetchMyArenas = async () => {
    try {
      const res = await fetch(`${API_URL}/api/trading-arena/my-arenas`, {
        credentials: "include",
      });
      if (res.ok) {
        const data = await res.json();
        setMyArenas(data.arenas || []);
      }
    } catch (err) {
      console.error("Failed to fetch my arenas:", err);
    }
  };

  const createArena = async () => {
    try {
      setArenaError("");
      setCreatingArena(true);

      const res = await fetch(`${API_URL}/api/trading-arena/arenas/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          slug: arenaSlug,
          description: arenaDescription,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setArenaError(data.detail || "Failed to create arena");
        setCreatingArena(false);
        return;
      }

      setShowCreateArena(false);
      setArenaSlug("");
      setArenaDescription("");
      fetchArenas();
      fetchMyArenas();
    } catch (err: any) {
      setArenaError(err.message);
    } finally {
      setCreatingArena(false);
    }
  };

  const createRoomInArena = async (slug: string) => {
    try {
      setError("");
      const res = await fetch(
        `${API_URL}/api/trading-arena/arenas/${slug}/rooms/create`,
        {
          method: "POST",
          credentials: "include",
        },
      );

      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to create room in arena");
        return;
      }

      setCurrentRoom(data.room);
      setIsHost(true);
      setView("room");
      connectWebSocket(data.room_id);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const joinRoom = async (roomId: string) => {
    try {
      setError("");
      const res = await fetch(`${API_URL}/api/trading-arena/rooms/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ room_id: roomId }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to join room");
        return;
      }

      setCurrentRoom(data.room);
      setPlayerState(data.player);
      setIsHost(data.room.host === user?.username);
      if (!data.rejoined) {
        setUsdxBalance((prev) => prev - 5);
      }
      setView("room");
      connectWebSocket(roomId);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleLeaveClick = () => {
    if (isHost || currentRoom?.host === user?.username) {
      setShowLeaveConfirm(true);
    } else {
      leaveRoom();
    }
  };

  const leaveRoom = async () => {
    try {
      if (!currentRoom) return;
      setShowLeaveConfirm(false);

      await fetch(
        `${API_URL}/api/trading-arena/rooms/${currentRoom.room_id}/leave`,
        {
          method: "POST",
          credentials: "include",
        },
      );

      wsRef.current?.close();
      stopPolling();
      setCurrentRoom(null);
      setIsHost(false);
      setView("lobby");
      fetchBalance();
    } catch (err) {
      console.error("Error leaving room:", err);
    }
  };

  const startGame = async () => {
    try {
      if (!currentRoom) return;
      setError("");

      const res = await fetch(
        `${API_URL}/api/trading-arena/rooms/${currentRoom.room_id}/start`,
        {
          method: "POST",
          credentials: "include",
        },
      );

      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Failed to start game");
        return;
      }

      setView("game");
      if (data.room) {
        setCurrentRoom(data.room);
      }
      startPolling(currentRoom.room_id);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const executeTrade = async (action: "buy" | "sell") => {
    try {
      if (!currentRoom || !tradeAmount) return;
      setError("");

      const amount = parseFloat(tradeAmount);
      if (isNaN(amount) || amount <= 0) {
        setError("Invalid amount");
        return;
      }

      const res = await fetch(`${API_URL}/api/trading-arena/trade`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          room_id: currentRoom.room_id,
          action,
          amount,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Trade failed");
        return;
      }

      setPlayerState(data.player);
      setTradeAmount("");
    } catch (err: any) {
      setError(err.message);
    }
  };

  const fetchPlayerState = useCallback(async () => {
    if (!currentRoom) return;
    try {
      const res = await fetch(
        `${API_URL}/api/trading-arena/rooms/${currentRoom.room_id}/player`,
        {
          credentials: "include",
        },
      );
      if (res.ok) {
        const data = await res.json();
        setPlayerState(data.player);
      }
    } catch (err) {
      console.error("Error fetching player state:", err);
    }
  }, [currentRoom]);

  useEffect(() => {
    if (currentRoom?.phase === "trading") {
      fetchPlayerState();
      const interval = setInterval(fetchPlayerState, 1000);
      return () => clearInterval(interval);
    } else if (currentRoom?.phase === "finished") {
      // Fetch once when game ends to get final trade_history for markers
      fetchPlayerState();
    }
  }, [currentRoom?.phase, fetchPlayerState]);

  if (loading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          background:
            "linear-gradient(135deg, #0a0a0f 0%, #0d1117 50%, #0a0a0f 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#e4e4e7",
        }}
      >
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              width: "48px",
              height: "48px",
              border: "3px solid rgba(234, 179, 8, 0.3)",
              borderTop: "3px solid #eab308",
              borderRadius: "50%",
              animation: "spin 1s linear infinite",
              margin: "0 auto 16px",
            }}
          />
          <p>Loading iTRADE...</p>
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  const containerStyle: React.CSSProperties = {
    minHeight: "100vh",
    background:
      "linear-gradient(135deg, #0a0a0f 0%, #0d1117 50%, #0a0a0f 100%)",
    color: "#e4e4e7",
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  };

  const headerStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: isMobile ? "12px 16px" : "16px 24px",
    borderBottom: "1px solid rgba(63, 63, 70, 0.5)",
    background: "rgba(10, 10, 15, 0.9)",
    backdropFilter: "blur(20px)",
    flexWrap: isMobile ? "wrap" : "nowrap",
    gap: isMobile ? "12px" : "0",
  };

  const logoStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: isMobile ? "8px" : "12px",
  };

  const iconStyle: React.CSSProperties = {
    width: isMobile ? "32px" : "40px",
    height: isMobile ? "32px" : "40px",
    borderRadius: "10px",
    background: "linear-gradient(135deg, #22c55e, #16a34a)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxShadow: "0 0 20px rgba(34, 197, 94, 0.3)",
  };

  const titleStyle: React.CSSProperties = {
    fontSize: isMobile ? "16px" : "20px",
    fontWeight: 600,
    background: "linear-gradient(135deg, #22c55e, #4ade80)",
    WebkitBackgroundClip: "text",
    WebkitTextFillColor: "transparent",
    backgroundClip: "text",
  };

  const balanceStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: isMobile ? "6px 12px" : "8px 16px",
    background: "rgba(39, 39, 42, 0.5)",
    borderRadius: "8px",
    border: "1px solid rgba(63, 63, 70, 0.5)",
    fontSize: isMobile ? "14px" : "16px",
  };

  const mainStyle: React.CSSProperties = {
    maxWidth: "1200px",
    margin: "0 auto",
    padding: isMobile ? "12px" : "24px",
  };

  const cardStyle: React.CSSProperties = {
    background: "rgba(24, 24, 27, 0.6)",
    border: "1px solid rgba(63, 63, 70, 0.4)",
    borderRadius: isMobile ? "12px" : "16px",
    padding: isMobile ? "16px" : "24px",
    marginBottom: isMobile ? "16px" : "24px",
  };

  const buttonPrimaryStyle: React.CSSProperties = {
    padding: isMobile ? "10px 16px" : "12px 24px",
    borderRadius: "10px",
    border: "none",
    background: "linear-gradient(135deg, #22c55e, #16a34a)",
    color: "white",
    fontSize: isMobile ? "14px" : "16px",
    fontWeight: 600,
    cursor: "pointer",
    boxShadow: "0 4px 15px rgba(34, 197, 94, 0.3)",
  };

  const buttonSecondaryStyle: React.CSSProperties = {
    padding: isMobile ? "10px 16px" : "12px 24px",
    borderRadius: "10px",
    border: "1px solid rgba(63, 63, 70, 0.5)",
    background: "rgba(39, 39, 42, 0.5)",
    color: "#a1a1aa",
    fontSize: isMobile ? "14px" : "16px",
    cursor: "pointer",
  };

  const inputStyle: React.CSSProperties = {
    padding: isMobile ? "10px 12px" : "12px 16px",
    borderRadius: "10px",
    border: "1px solid rgba(63, 63, 70, 0.5)",
    background: "rgba(24, 24, 27, 0.8)",
    color: "#e4e4e7",
    fontSize: isMobile ? "14px" : "16px",
    width: "100%",
  };

  return (
    <div style={containerStyle}>
      <header style={headerStyle}>
        <div style={logoStyle}>
          <div style={iconStyle}>
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="white"
              strokeWidth="2"
            >
              <path d="M3 3v18h18" />
              <path d="M18 9l-5 5-4-4-3 3" />
            </svg>
          </div>
          <div>
            <div style={titleStyle}>iTRADE</div>
            <div style={{ fontSize: "12px", color: "#71717a" }}>
              Multiplayer Trading Arena
            </div>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: isMobile ? "8px" : "16px",
            flexWrap: "wrap",
          }}
        >
          {user ? (
            <div style={balanceStyle}>
              <span style={{ color: "#71717a" }}>
                {isMobile ? "$" : "USDx:"}
              </span>
              <span style={{ color: "#22c55e", fontWeight: 600 }}>
                {isMobile ? "" : "$"}
                {(Number(usdxBalance) || 0).toFixed(2)}
              </span>
            </div>
          ) : (
            <Link href="/news/auth/login" style={{ textDecoration: "none" }}>
              <button style={buttonPrimaryStyle}>
                {isMobile ? "Login" : "Login to Play"}
              </button>
            </Link>
          )}
          <Link href="/news" style={{ textDecoration: "none" }}>
            <button style={buttonSecondaryStyle}>
              {isMobile ? "iNEWS" : "Back to iNEWS"}
            </button>
          </Link>
        </div>
      </header>

      <main style={mainStyle}>
        {error && (
          <div
            style={{
              padding: "12px 16px",
              background: "rgba(239, 68, 68, 0.1)",
              border: "1px solid rgba(239, 68, 68, 0.3)",
              borderRadius: "10px",
              color: "#ef4444",
              marginBottom: "24px",
            }}
          >
            {error}
          </div>
        )}

        {view === "lobby" && (
          <>
            <div style={cardStyle}>
              <h2
                style={{
                  fontSize: isMobile ? "20px" : "24px",
                  fontWeight: 600,
                  marginBottom: isMobile ? "12px" : "16px",
                }}
              >
                Trading Arena
              </h2>
              <p
                style={{
                  color: "#a1a1aa",
                  marginBottom: isMobile ? "16px" : "24px",
                  lineHeight: 1.6,
                  fontSize: isMobile ? "14px" : "16px",
                }}
              >
                Compete against up to 40 players! Pay 5 USDx to enter, get
                10,000 IGP to trade.
                {!isMobile &&
                  " React to volatile price movements - buy low, sell high."}{" "}
                Top 5 players win prizes from the pot!
              </p>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile
                    ? "repeat(3, 1fr)"
                    : "repeat(5, 1fr)",
                  gap: isMobile ? "8px" : "12px",
                  marginBottom: isMobile ? "16px" : "24px",
                }}
              >
                {[
                  { place: "1st", prize: "30%", color: "#fbbf24" },
                  { place: "2nd", prize: "15%", color: "#9ca3af" },
                  { place: "3rd", prize: "10%", color: "#b45309" },
                  { place: "4th", prize: "5%", color: "#71717a" },
                  { place: "5th", prize: "5%", color: "#71717a" },
                ].map((p) => (
                  <div
                    key={p.place}
                    style={{
                      padding: "16px",
                      background: "rgba(39, 39, 42, 0.5)",
                      borderRadius: "10px",
                      textAlign: "center",
                    }}
                  >
                    <div
                      style={{
                        color: p.color,
                        fontSize: "20px",
                        fontWeight: 700,
                      }}
                    >
                      {p.place}
                    </div>
                    <div
                      style={{
                        color: "#22c55e",
                        fontSize: "18px",
                        fontWeight: 600,
                      }}
                    >
                      {p.prize}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {openLobbies.length > 0 && (
              <div style={cardStyle}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "12px",
                    marginBottom: "20px",
                  }}
                >
                  <div
                    style={{
                      width: "12px",
                      height: "12px",
                      borderRadius: "50%",
                      background: "#22c55e",
                      boxShadow: "0 0 12px #22c55e",
                      animation: "pulse 1.5s infinite",
                    }}
                  />
                  <h3 style={{ fontSize: "18px", fontWeight: 600, margin: 0 }}>
                    Open Lobbies
                  </h3>
                  <span style={{ fontSize: "13px", color: "#71717a" }}>
                    Join & Play Now
                  </span>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile
                      ? "1fr"
                      : "repeat(auto-fill, minmax(280px, 1fr))",
                    gap: "12px",
                  }}
                >
                  {openLobbies.map((lobby) => (
                    <div
                      key={lobby.room_id}
                      style={{
                        padding: "16px",
                        background:
                          "linear-gradient(135deg, rgba(34, 197, 94, 0.1) 0%, rgba(16, 185, 129, 0.05) 100%)",
                        borderRadius: "10px",
                        border: "1px solid rgba(34, 197, 94, 0.3)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                          marginBottom: "12px",
                        }}
                      >
                        <div>
                          <div
                            style={{
                              fontSize: "14px",
                              fontWeight: 600,
                              color: "#22c55e",
                            }}
                          >
                            Waiting for Players
                          </div>
                          <div
                            style={{
                              fontSize: "12px",
                              color: "#71717a",
                              marginTop: "2px",
                            }}
                          >
                            Host: {lobby.host}
                          </div>
                        </div>
                        <div
                          style={{
                            padding: "4px 10px",
                            background: "rgba(34, 197, 94, 0.2)",
                            borderRadius: "6px",
                            fontSize: "12px",
                            color: "#22c55e",
                            fontWeight: 600,
                          }}
                        >
                          {lobby.player_count}/{lobby.max_players}
                        </div>
                      </div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <div style={{ fontSize: "13px", color: "#a1a1aa" }}>
                          Entry: {lobby.entry_fee} USDx
                        </div>
                        {user ? (
                          <button
                            style={{
                              ...buttonPrimaryStyle,
                              padding: "8px 16px",
                              fontSize: "13px",
                              background:
                                "linear-gradient(135deg, #22c55e 0%, #16a34a 100%)",
                            }}
                            onClick={async () => {
                              try {
                                const res = await fetch(
                                  `${API_URL}/api/trading-arena/rooms/${lobby.room_id}/join`,
                                  {
                                    method: "POST",
                                    headers: {
                                      "Content-Type": "application/json",
                                    },
                                    credentials: "include",
                                  },
                                );
                                if (res.ok) {
                                  const data = await res.json();
                                  setCurrentRoom(data.room);
                                  setView("room");
                                  startPolling(data.room.room_id);
                                } else {
                                  const data = await res.json();
                                  setError(
                                    data.detail || "Failed to join lobby",
                                  );
                                }
                              } catch (err) {
                                setError("Failed to join lobby");
                              }
                            }}
                          >
                            Join Game
                          </button>
                        ) : (
                          <Link
                            href="/news/auth/login"
                            style={{ textDecoration: "none" }}
                          >
                            <button
                              style={{
                                ...buttonSecondaryStyle,
                                padding: "8px 16px",
                                fontSize: "13px",
                              }}
                            >
                              Login to Join
                            </button>
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={cardStyle}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: "16px",
                }}
              >
                <div>
                  <h3 style={{ fontSize: "18px", fontWeight: 600, margin: 0 }}>
                    Creator Arenas
                  </h3>
                  <p
                    style={{
                      fontSize: "13px",
                      color: "#71717a",
                      margin: "4px 0 0 0",
                    }}
                  >
                    Branded trading arenas - creators earn 5% of every game
                  </p>
                </div>
                {user &&
                  (user.premium ||
                    user.is_premium ||
                    user.role === "super_admin" ||
                    user.role === "admin") && (
                    <button
                      style={{
                        ...buttonPrimaryStyle,
                        background:
                          "linear-gradient(135deg, #8b5cf6 0%, #d946ef 100%)",
                      }}
                      onClick={() => setShowCreateArena(true)}
                    >
                      + Create Arena
                    </button>
                  )}
              </div>

              {arenas.length === 0 ? (
                <p style={{ color: "#71717a" }}>
                  No arenas yet. Premium users can create permanent branded
                  arenas!
                </p>
              ) : (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile
                      ? "1fr"
                      : "repeat(auto-fill, minmax(300px, 1fr))",
                    gap: "12px",
                  }}
                >
                  {arenas.map((arena) => (
                    <div
                      key={arena.slug}
                      style={{
                        padding: "16px",
                        background:
                          "linear-gradient(135deg, rgba(139, 92, 246, 0.1) 0%, rgba(217, 70, 239, 0.05) 100%)",
                        borderRadius: "10px",
                        border: "1px solid rgba(139, 92, 246, 0.3)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "flex-start",
                          marginBottom: "8px",
                        }}
                      >
                        <div>
                          <div
                            style={{
                              fontSize: "16px",
                              fontWeight: 700,
                              color: "#a78bfa",
                            }}
                          >
                            IGP/{arena.slug.toUpperCase()}
                          </div>
                          <div style={{ fontSize: "12px", color: "#71717a" }}>
                            by {arena.creator}
                          </div>
                        </div>
                        <div
                          style={{
                            padding: "4px 8px",
                            background: "rgba(34, 197, 94, 0.2)",
                            borderRadius: "6px",
                            fontSize: "11px",
                            color: "#22c55e",
                          }}
                        >
                          {arena.total_games} games
                        </div>
                      </div>
                      {arena.description && (
                        <p
                          style={{
                            fontSize: "13px",
                            color: "#a1a1aa",
                            margin: "8px 0",
                            lineHeight: 1.4,
                          }}
                        >
                          {arena.description}
                        </p>
                      )}
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginTop: "12px",
                        }}
                      >
                        <div style={{ fontSize: "13px", color: "#71717a" }}>
                          Vol: ${arena.total_volume?.toFixed(0) || 0}
                        </div>
                        {user ? (
                          <button
                            style={{
                              ...buttonPrimaryStyle,
                              padding: "8px 16px",
                              fontSize: "13px",
                            }}
                            onClick={() => createRoomInArena(arena.slug)}
                          >
                            Play (5 USDx)
                          </button>
                        ) : (
                          <Link
                            href="/news/auth/login"
                            style={{ textDecoration: "none" }}
                          >
                            <button
                              style={{
                                ...buttonSecondaryStyle,
                                padding: "8px 16px",
                                fontSize: "13px",
                              }}
                            >
                              Login to Play
                            </button>
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {liveGames.length > 0 && (
              <div style={cardStyle}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "12px",
                    marginBottom: "20px",
                  }}
                >
                  <div
                    style={{
                      width: "12px",
                      height: "12px",
                      borderRadius: "50%",
                      background: "#ef4444",
                      boxShadow: "0 0 12px #ef4444",
                      animation: "pulse 1.5s infinite",
                    }}
                  />
                  <h3 style={{ fontSize: "18px", fontWeight: 600, margin: 0 }}>
                    Live Games
                  </h3>
                  <span style={{ fontSize: "13px", color: "#71717a" }}>
                    Watch & Learn
                  </span>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile
                      ? "1fr"
                      : "repeat(auto-fill, minmax(340px, 1fr))",
                    gap: "16px",
                  }}
                >
                  {liveGames.map((game) => {
                    const prices = game.recent_prices || [];
                    const high = prices.length > 0 ? Math.max(...prices) : 100;
                    const low = prices.length > 0 ? Math.min(...prices) : 100;
                    const avg =
                      prices.length > 0
                        ? prices.reduce((a: number, b: number) => a + b, 0) /
                          prices.length
                        : 100;
                    const volatility =
                      prices.length > 1
                        ? (((high - low) / avg) * 100).toFixed(1)
                        : "0.0";
                    const isUp = game.price_change >= 0;

                    return (
                      <div
                        key={game.room_id}
                        onClick={() => {
                          setSpectatingRoom(game.room_id);
                          setView("spectate");
                        }}
                        style={{
                          background:
                            spectatingRoom === game.room_id
                              ? "linear-gradient(135deg, rgba(34, 197, 94, 0.15) 0%, rgba(16, 185, 129, 0.1) 100%)"
                              : "rgba(39, 39, 42, 0.5)",
                          border:
                            spectatingRoom === game.room_id
                              ? "1px solid rgba(34, 197, 94, 0.5)"
                              : "1px solid rgba(63, 63, 70, 0.3)",
                          borderRadius: "12px",
                          padding: isMobile ? "12px" : "16px",
                          cursor: "pointer",
                          transition: "all 0.2s ease",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "flex-start",
                            marginBottom: "12px",
                          }}
                        >
                          <div>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                              }}
                            >
                              <span
                                style={{ fontWeight: 600, fontSize: "15px" }}
                              >
                                Room {game.room_id}
                              </span>
                              <span
                                style={{
                                  fontSize: "11px",
                                  padding: "2px 6px",
                                  borderRadius: "4px",
                                  background:
                                    game.phase === "countdown"
                                      ? "rgba(251, 191, 36, 0.2)"
                                      : game.phase === "finished"
                                        ? "rgba(168, 85, 247, 0.2)"
                                        : "rgba(239, 68, 68, 0.2)",
                                  color:
                                    game.phase === "countdown"
                                      ? "#fbbf24"
                                      : game.phase === "finished"
                                        ? "#a855f7"
                                        : "#ef4444",
                                  fontWeight: 600,
                                }}
                              >
                                {game.phase === "countdown"
                                  ? "STARTING"
                                  : game.phase === "finished"
                                    ? "FINALE"
                                    : "LIVE"}
                              </span>
                            </div>
                            <div
                              style={{
                                fontSize: "13px",
                                color: "#71717a",
                                marginTop: "4px",
                              }}
                            >
                              {game.player_count} players | ${game.total_pot}{" "}
                              pot
                            </div>
                          </div>
                          <div style={{ textAlign: "right" }}>
                            <div
                              style={{
                                fontSize: "20px",
                                fontWeight: 700,
                                color: isUp ? "#22c55e" : "#ef4444",
                              }}
                            >
                              ${game.current_price.toFixed(2)}
                            </div>
                            <div
                              style={{
                                fontSize: "13px",
                                color: isUp ? "#22c55e" : "#ef4444",
                              }}
                            >
                              {isUp ? "+" : ""}
                              {game.price_change_percent.toFixed(2)}%
                            </div>
                          </div>
                        </div>

                        <div
                          style={{
                            height: "50px",
                            marginBottom: "12px",
                            position: "relative",
                            overflow: "hidden",
                          }}
                        >
                          <svg
                            width="100%"
                            height="50"
                            preserveAspectRatio="none"
                            viewBox={`0 0 ${prices.length || 1} 50`}
                          >
                            <defs>
                              <linearGradient
                                id={`grad-${game.room_id}`}
                                x1="0%"
                                y1="0%"
                                x2="0%"
                                y2="100%"
                              >
                                <stop
                                  offset="0%"
                                  stopColor={isUp ? "#22c55e" : "#ef4444"}
                                  stopOpacity="0.3"
                                />
                                <stop
                                  offset="100%"
                                  stopColor={isUp ? "#22c55e" : "#ef4444"}
                                  stopOpacity="0"
                                />
                              </linearGradient>
                            </defs>
                            {prices.length > 1 && (
                              <>
                                <path
                                  d={`M0,${50 - ((prices[0] - low) / (high - low || 1)) * 45} ${prices
                                    .map(
                                      (p: number, i: number) =>
                                        `L${i},${50 - ((p - low) / (high - low || 1)) * 45}`,
                                    )
                                    .join(
                                      " ",
                                    )} L${prices.length - 1},50 L0,50 Z`}
                                  fill={`url(#grad-${game.room_id})`}
                                />
                                <path
                                  d={`M0,${50 - ((prices[0] - low) / (high - low || 1)) * 45} ${prices
                                    .map(
                                      (p: number, i: number) =>
                                        `L${i},${50 - ((p - low) / (high - low || 1)) * 45}`,
                                    )
                                    .join(" ")}`}
                                  fill="none"
                                  stroke={isUp ? "#22c55e" : "#ef4444"}
                                  strokeWidth="1.5"
                                />
                              </>
                            )}
                          </svg>
                        </div>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(4, 1fr)",
                            gap: isMobile ? "4px" : "8px",
                            marginBottom: "10px",
                          }}
                        >
                          <div
                            style={{
                              textAlign: "center",
                              padding: isMobile ? "6px 4px" : "8px",
                              background: "rgba(0,0,0,0.3)",
                              borderRadius: "6px",
                            }}
                          >
                            <div
                              style={{
                                fontSize: isMobile ? "9px" : "11px",
                                color: "#71717a",
                                marginBottom: "2px",
                              }}
                            >
                              HIGH
                            </div>
                            <div
                              style={{
                                fontSize: isMobile ? "11px" : "13px",
                                fontWeight: 600,
                                color: "#22c55e",
                              }}
                            >
                              ${high.toFixed(2)}
                            </div>
                          </div>
                          <div
                            style={{
                              textAlign: "center",
                              padding: isMobile ? "6px 4px" : "8px",
                              background: "rgba(0,0,0,0.3)",
                              borderRadius: "6px",
                            }}
                          >
                            <div
                              style={{
                                fontSize: isMobile ? "9px" : "11px",
                                color: "#71717a",
                                marginBottom: "2px",
                              }}
                            >
                              LOW
                            </div>
                            <div
                              style={{
                                fontSize: isMobile ? "11px" : "13px",
                                fontWeight: 600,
                                color: "#ef4444",
                              }}
                            >
                              ${low.toFixed(2)}
                            </div>
                          </div>
                          <div
                            style={{
                              textAlign: "center",
                              padding: isMobile ? "6px 4px" : "8px",
                              background: "rgba(0,0,0,0.3)",
                              borderRadius: "6px",
                            }}
                          >
                            <div
                              style={{
                                fontSize: isMobile ? "9px" : "11px",
                                color: "#71717a",
                                marginBottom: "2px",
                              }}
                            >
                              AVG
                            </div>
                            <div
                              style={{
                                fontSize: isMobile ? "11px" : "13px",
                                fontWeight: 600,
                                color: "#fbbf24",
                              }}
                            >
                              ${avg.toFixed(2)}
                            </div>
                          </div>
                          <div
                            style={{
                              textAlign: "center",
                              padding: isMobile ? "6px 4px" : "8px",
                              background: "rgba(0,0,0,0.3)",
                              borderRadius: "6px",
                            }}
                          >
                            <div
                              style={{
                                fontSize: isMobile ? "9px" : "11px",
                                color: "#71717a",
                                marginBottom: "2px",
                              }}
                            >
                              VOL
                            </div>
                            <div
                              style={{
                                fontSize: isMobile ? "11px" : "13px",
                                fontWeight: 600,
                                color: "#a855f7",
                              }}
                            >
                              {volatility}%
                            </div>
                          </div>
                        </div>

                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "8px",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              gap: "4px",
                              flexWrap: "wrap",
                              flex: 1,
                              minWidth: 0,
                              overflow: "hidden",
                            }}
                          >
                            {(game.top_players || [])
                              .slice(0, 3)
                              .map((player: any, i: number) => (
                                <div
                                  key={player.username}
                                  style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "3px",
                                    padding: "3px 6px",
                                    background: "rgba(0,0,0,0.3)",
                                    borderRadius: "4px",
                                    fontSize: "11px",
                                    minWidth: 0,
                                    maxWidth: isMobile ? "90px" : "110px",
                                  }}
                                >
                                  <span
                                    style={{
                                      color: ["#fbbf24", "#9ca3af", "#b45309"][
                                        i
                                      ],
                                      flexShrink: 0,
                                    }}
                                  >
                                    #{i + 1}
                                  </span>
                                  <span
                                    style={{
                                      color: "#e4e4e7",
                                      overflow: "hidden",
                                      textOverflow: "ellipsis",
                                      whiteSpace: "nowrap",
                                      minWidth: 0,
                                    }}
                                  >
                                    {player.username
                                      .replace("[BOT]", "")
                                      .slice(0, 6)}
                                  </span>
                                  <span
                                    style={{
                                      color:
                                        player.pnl_percent >= 0
                                          ? "#22c55e"
                                          : "#ef4444",
                                      fontWeight: 600,
                                      flexShrink: 0,
                                    }}
                                  >
                                    {player.pnl_percent >= 0 ? "+" : ""}
                                    {player.pnl_percent.toFixed(0)}%
                                  </span>
                                </div>
                              ))}
                          </div>
                          <div
                            style={{
                              fontSize: "12px",
                              color: "#f97316",
                              fontWeight: 600,
                              flexShrink: 0,
                            }}
                          >
                            {Math.floor(game.time_remaining / 60)}:
                            {(game.time_remaining % 60)
                              .toString()
                              .padStart(2, "0")}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {spectatingRoom && spectatorData && (
              <div
                style={{
                  ...cardStyle,
                  border: "1px solid rgba(34, 197, 94, 0.4)",
                  background:
                    "linear-gradient(135deg, rgba(24, 24, 27, 0.9) 0%, rgba(10, 10, 15, 0.95) 100%)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "16px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                    }}
                  >
                    <div
                      style={{
                        width: "10px",
                        height: "10px",
                        borderRadius: "50%",
                        background: "#22c55e",
                        boxShadow: "0 0 10px #22c55e",
                        animation: "pulse 1.5s infinite",
                      }}
                    />
                    <h3
                      style={{ fontSize: "18px", fontWeight: 600, margin: 0 }}
                    >
                      Spectating Room {spectatorData.room_id}
                    </h3>
                  </div>
                  <button
                    onClick={() => {
                      setSpectatingRoom(null);
                      setSpectatorData(null);
                    }}
                    style={{
                      padding: "6px 12px",
                      fontSize: "13px",
                      background: "rgba(63, 63, 70, 0.5)",
                      border: "1px solid rgba(63, 63, 70, 0.5)",
                      borderRadius: "6px",
                      color: "#a1a1aa",
                      cursor: "pointer",
                    }}
                  >
                    Close
                  </button>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile ? "1fr" : "2fr 1fr",
                    gap: "16px",
                  }}
                >
                  <div
                    style={{
                      background: "rgba(0,0,0,0.3)",
                      borderRadius: "10px",
                      padding: "12px",
                      height: "200px",
                      position: "relative",
                    }}
                  >
                    <div
                      style={{
                        position: "absolute",
                        top: "12px",
                        left: "12px",
                        fontSize: "13px",
                        color: "#71717a",
                      }}
                    >
                      Price Chart
                    </div>
                    <svg
                      width="100%"
                      height="100%"
                      preserveAspectRatio="none"
                      viewBox="0 0 100 100"
                    >
                      {(() => {
                        const ph = spectatorData.price_history || [];
                        const prices = ph.map((p: any) => p.price || p);
                        if (prices.length < 2) return null;
                        const high = Math.max(...prices);
                        const low = Math.min(...prices);
                        const range = high - low || 1;
                        const isUp = prices[prices.length - 1] >= prices[0];

                        return (
                          <>
                            <defs>
                              <linearGradient
                                id="spectate-grad"
                                x1="0%"
                                y1="0%"
                                x2="0%"
                                y2="100%"
                              >
                                <stop
                                  offset="0%"
                                  stopColor={isUp ? "#22c55e" : "#ef4444"}
                                  stopOpacity="0.4"
                                />
                                <stop
                                  offset="100%"
                                  stopColor={isUp ? "#22c55e" : "#ef4444"}
                                  stopOpacity="0"
                                />
                              </linearGradient>
                            </defs>
                            <path
                              d={`M0,${100 - ((prices[0] - low) / range) * 80 - 10} ${prices
                                .map(
                                  (p: number, i: number) =>
                                    `L${(i / (prices.length - 1)) * 100},${100 - ((p - low) / range) * 80 - 10}`,
                                )
                                .join(" ")} L100,100 L0,100 Z`}
                              fill="url(#spectate-grad)"
                            />
                            <path
                              d={`M0,${100 - ((prices[0] - low) / range) * 80 - 10} ${prices
                                .map(
                                  (p: number, i: number) =>
                                    `L${(i / (prices.length - 1)) * 100},${100 - ((p - low) / range) * 80 - 10}`,
                                )
                                .join(" ")}`}
                              fill="none"
                              stroke={isUp ? "#22c55e" : "#ef4444"}
                              strokeWidth="0.8"
                            />
                          </>
                        );
                      })()}
                    </svg>
                    <div
                      style={{
                        position: "absolute",
                        bottom: "12px",
                        right: "12px",
                        textAlign: "right",
                      }}
                    >
                      <div
                        style={{
                          fontSize: "24px",
                          fontWeight: 700,
                          color:
                            spectatorData.current_price >= 100
                              ? "#22c55e"
                              : "#ef4444",
                        }}
                      >
                        ${spectatorData.current_price?.toFixed(2)}
                      </div>
                      <div style={{ fontSize: "12px", color: "#71717a" }}>
                        {Math.floor(spectatorData.time_remaining / 60)}:
                        {(spectatorData.time_remaining % 60)
                          .toString()
                          .padStart(2, "0")}{" "}
                        remaining
                      </div>
                    </div>
                  </div>

                  <div
                    style={{
                      background: "rgba(0,0,0,0.3)",
                      borderRadius: "10px",
                      padding: "12px",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "13px",
                        color: "#71717a",
                        marginBottom: "12px",
                      }}
                    >
                      Leaderboard
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "6px",
                      }}
                    >
                      {(spectatorData.leaderboard || [])
                        .slice(0, 8)
                        .map((player: any, i: number) => (
                          <div
                            key={player.username}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              padding: "6px 8px",
                              background:
                                i < 3
                                  ? "rgba(34, 197, 94, 0.1)"
                                  : "transparent",
                              borderRadius: "6px",
                              fontSize: "13px",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                              }}
                            >
                              <span
                                style={{
                                  width: "20px",
                                  fontWeight: 600,
                                  color:
                                    i < 3
                                      ? ["#fbbf24", "#9ca3af", "#b45309"][i]
                                      : "#71717a",
                                }}
                              >
                                {i + 1}
                              </span>
                              <span
                                style={{
                                  maxWidth: "80px",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                  color: "#e4e4e7",
                                }}
                              >
                                {player.username}
                              </span>
                            </div>
                            <span
                              style={{
                                fontWeight: 600,
                                color:
                                  player.pnl_percent >= 0
                                    ? "#22c55e"
                                    : "#ef4444",
                              }}
                            >
                              {player.pnl_percent >= 0 ? "+" : ""}
                              {player.pnl_percent.toFixed(1)}%
                            </span>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {view === "room" && currentRoom && (
          <div style={cardStyle}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "24px",
              }}
            >
              <div>
                <h2 style={{ fontSize: "24px", fontWeight: 600 }}>
                  Room {currentRoom.room_id}
                </h2>
                <p style={{ color: "#71717a" }}>Waiting for players...</p>
              </div>
              <div style={{ display: "flex", gap: "12px" }}>
                {(currentRoom.host === user?.username || isHost) && (
                  <button
                    style={{
                      ...buttonPrimaryStyle,
                      background:
                        "linear-gradient(135deg, #22c55e 0%, #16a34a 100%)",
                      fontSize: "16px",
                      fontWeight: 700,
                    }}
                    onClick={startGame}
                  >
                    🚀 Start Game
                  </button>
                )}
                <button style={buttonSecondaryStyle} onClick={handleLeaveClick}>
                  Leave
                </button>
              </div>
            </div>

            <div
              style={{
                padding: "16px",
                background: "rgba(34, 197, 94, 0.1)",
                border: "1px solid rgba(34, 197, 94, 0.3)",
                borderRadius: "10px",
                marginBottom: "24px",
              }}
            >
              <div
                style={{ fontSize: "32px", fontWeight: 700, color: "#22c55e" }}
              >
                ${(Number(currentRoom.total_pot) || 0).toFixed(2)} USDx
              </div>
              <div style={{ color: "#71717a" }}>Total Prize Pool</div>
            </div>

            <h3
              style={{
                fontSize: "18px",
                fontWeight: 600,
                marginBottom: "12px",
              }}
            >
              Players ({Object.keys(currentRoom.players).length}/
              {currentRoom.max_players})
            </h3>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
                gap: "12px",
              }}
            >
              {Object.keys(currentRoom.players).map((username) => (
                <div
                  key={username}
                  style={{
                    padding: "12px",
                    background:
                      username === currentRoom.host
                        ? "rgba(234, 179, 8, 0.1)"
                        : "rgba(39, 39, 42, 0.5)",
                    border:
                      username === currentRoom.host
                        ? "1px solid rgba(234, 179, 8, 0.3)"
                        : "1px solid rgba(63, 63, 70, 0.3)",
                    borderRadius: "8px",
                  }}
                >
                  <div style={{ fontWeight: 500 }}>{username}</div>
                  {username === currentRoom.host && (
                    <div style={{ fontSize: "12px", color: "#eab308" }}>
                      Host
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {view === "game" && currentRoom && (
          <>
            {currentRoom.phase === "countdown" && (
              <div
                style={{
                  ...cardStyle,
                  textAlign: "center",
                  padding: isMobile ? "40px 20px" : "60px",
                }}
              >
                <div
                  style={{
                    fontSize: isMobile ? "56px" : "72px",
                    fontWeight: 700,
                    color: "#22c55e",
                  }}
                >
                  {countdown}
                </div>
                <div
                  style={{
                    fontSize: isMobile ? "18px" : "24px",
                    color: "#a1a1aa",
                  }}
                >
                  Game starting...
                </div>
              </div>
            )}

            {(currentRoom.phase === "trading" ||
              currentRoom.phase === "finished") && (
              <>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile ? "1fr" : "1fr 300px",
                    gap: isMobile ? "16px" : "24px",
                  }}
                >
                  <div>
                    <div style={cardStyle}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: "16px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "baseline",
                            gap: "12px",
                          }}
                        >
                          <span
                            style={{
                              fontSize: isMobile ? "28px" : "36px",
                              fontWeight: 800,
                              fontFamily: "'SF Mono', monospace",
                              color:
                                priceTrend === "up"
                                  ? "#22c55e"
                                  : priceTrend === "down"
                                    ? "#ef4444"
                                    : "#a855f7",
                              textShadow: pulseEffect
                                ? `0 0 20px ${priceTrend === "up" ? "rgba(34, 197, 94, 0.6)" : "rgba(239, 68, 68, 0.6)"}`
                                : "none",
                              transition:
                                "color 0.3s ease, text-shadow 0.3s ease",
                            }}
                          >
                            $
                            {(Number(currentRoom.current_price) || 0).toFixed(
                              2,
                            )}
                          </span>
                          <span
                            style={{
                              color: currentRoom.arena_slug
                                ? "#a78bfa"
                                : "#71717a",
                              fontSize: isMobile ? "13px" : "15px",
                              fontWeight: currentRoom.arena_slug ? 700 : 500,
                              background: currentRoom.arena_slug
                                ? "rgba(168, 85, 247, 0.15)"
                                : "transparent",
                              padding: currentRoom.arena_slug
                                ? "4px 10px"
                                : "0",
                              borderRadius: "6px",
                              border: currentRoom.arena_slug
                                ? "1px solid rgba(168, 85, 247, 0.3)"
                                : "none",
                            }}
                          >
                            {currentRoom.trading_pair || "IGP/ITC"}
                          </span>
                        </div>
                        {currentRoom.phase === "trading" && (
                          <div
                            style={{
                              padding: "10px 20px",
                              background:
                                timeRemaining <= 30
                                  ? "linear-gradient(135deg, rgba(239, 68, 68, 0.2), rgba(239, 68, 68, 0.1))"
                                  : "linear-gradient(135deg, rgba(139, 92, 246, 0.2), rgba(139, 92, 246, 0.1))",
                              border:
                                timeRemaining <= 30
                                  ? "2px solid rgba(239, 68, 68, 0.5)"
                                  : "1px solid rgba(139, 92, 246, 0.3)",
                              borderRadius: "10px",
                              color:
                                timeRemaining <= 30 ? "#ef4444" : "#a855f7",
                              fontWeight: 800,
                              fontSize: isMobile ? "18px" : "22px",
                              fontFamily: "'SF Mono', monospace",
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              boxShadow:
                                timeRemaining <= 30
                                  ? "0 0 20px rgba(239, 68, 68, 0.3)"
                                  : "none",
                              animation:
                                timeRemaining <= 10
                                  ? "urgentPulse 0.5s infinite"
                                  : "none",
                            }}
                          >
                            <span style={{ fontSize: "14px" }}>⏱️</span>
                            {Math.floor(timeRemaining / 60)}:
                            {(Math.floor(timeRemaining) % 60)
                              .toString()
                              .padStart(2, "0")}
                          </div>
                        )}
                        {currentRoom.phase === "finished" && (
                          <div
                            style={{
                              padding: "12px 24px",
                              background:
                                "linear-gradient(135deg, rgba(34, 197, 94, 0.2), rgba(16, 185, 129, 0.1))",
                              border: "2px solid rgba(34, 197, 94, 0.5)",
                              borderRadius: "10px",
                              color: "#22c55e",
                              fontWeight: 800,
                              fontSize: isMobile ? "16px" : "18px",
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              boxShadow: "0 0 20px rgba(34, 197, 94, 0.3)",
                            }}
                          >
                            <span>🏆</span> GAME OVER
                          </div>
                        )}
                      </div>
                      {/* Momentum Indicator - Positioned outside chart, upper right */}
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "flex-end",
                          marginBottom: "6px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "12px",
                            background:
                              "linear-gradient(135deg, rgba(24, 24, 27, 0.95), rgba(39, 39, 42, 0.9))",
                            padding: isMobile ? "6px 10px" : "8px 14px",
                            borderRadius: "20px",
                            border: "1px solid rgba(139, 92, 246, 0.3)",
                            boxShadow: "0 4px 12px rgba(0, 0, 0, 0.3)",
                          }}
                        >
                          <div
                            style={{
                              fontSize: "9px",
                              color: "#71717a",
                              textTransform: "uppercase",
                              letterSpacing: "1px",
                              fontWeight: 600,
                            }}
                          >
                            MTM
                          </div>
                          <div
                            style={{
                              width: isMobile ? "60px" : "80px",
                              height: "4px",
                              background: "rgba(63, 63, 70, 0.5)",
                              borderRadius: "2px",
                              overflow: "hidden",
                              position: "relative",
                            }}
                          >
                            <div
                              style={{
                                position: "absolute",
                                left: "50%",
                                width: "1px",
                                height: "100%",
                                background: "#52525b",
                              }}
                            />
                            <div
                              style={{
                                position: "absolute",
                                left:
                                  priceVelocity >= 0
                                    ? "50%"
                                    : `${50 + Math.max(priceVelocity, -50)}%`,
                                width: `${Math.min(Math.abs(priceVelocity), 50)}%`,
                                height: "100%",
                                background:
                                  priceVelocity >= 0
                                    ? "linear-gradient(90deg, #22c55e, #4ade80)"
                                    : "linear-gradient(90deg, #ef4444, #f87171)",
                                borderRadius: "2px",
                                transition: "all 0.3s ease-out",
                                boxShadow:
                                  priceVelocity >= 0
                                    ? "0 0 6px rgba(34, 197, 94, 0.6)"
                                    : "0 0 6px rgba(239, 68, 68, 0.6)",
                              }}
                            />
                          </div>
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              fontFamily: "monospace",
                              color: priceVelocity >= 0 ? "#22c55e" : "#ef4444",
                              minWidth: "42px",
                            }}
                          >
                            {priceVelocity >= 0 ? "+" : ""}
                            {priceVelocity.toFixed(1)}%
                          </span>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "4px",
                              paddingLeft: "8px",
                              borderLeft: "1px solid rgba(113, 113, 122, 0.3)",
                            }}
                          >
                            <div
                              style={{
                                width: "6px",
                                height: "6px",
                                borderRadius: "50%",
                                background:
                                  priceTrend === "up"
                                    ? "#22c55e"
                                    : priceTrend === "down"
                                      ? "#ef4444"
                                      : "#a855f7",
                                boxShadow: `0 0 6px ${priceTrend === "up" ? "#22c55e" : priceTrend === "down" ? "#ef4444" : "#a855f7"}`,
                                animation: pulseEffect
                                  ? "epicPulse 0.5s ease-out"
                                  : "none",
                              }}
                            />
                            <span
                              style={{
                                fontSize: "10px",
                                fontWeight: 600,
                                color:
                                  priceTrend === "up"
                                    ? "#22c55e"
                                    : priceTrend === "down"
                                      ? "#ef4444"
                                      : "#a855f7",
                              }}
                            >
                              {priceTrend === "up"
                                ? "↑"
                                : priceTrend === "down"
                                  ? "↓"
                                  : "→"}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Epic Chart Container with Visual Effects */}
                      <div
                        style={{
                          position: "relative",
                          width: "100%",
                          marginBottom: "8px",
                        }}
                      >
                        {/* Big Move Alert Overlay - Commented out per user request */}
                        {/* {bigMoveAlert && (
                          <div style={{
                            position: 'absolute',
                            top: '50%',
                            left: '50%',
                            transform: 'translate(-50%, -50%)',
                            zIndex: 100,
                            fontSize: isMobile ? '48px' : '72px',
                            fontWeight: 900,
                            color: bigMoveAlert === 'PUMP!' ? '#22c55e' : '#ef4444',
                            textShadow: bigMoveAlert === 'PUMP!' 
                              ? '0 0 40px rgba(34, 197, 94, 0.8), 0 0 80px rgba(34, 197, 94, 0.4)' 
                              : '0 0 40px rgba(239, 68, 68, 0.8), 0 0 80px rgba(239, 68, 68, 0.4)',
                            animation: 'epicPulse 0.5s ease-out',
                            pointerEvents: 'none',
                            fontFamily: "'Impact', sans-serif",
                            letterSpacing: '4px'
                          }}>
                            {bigMoveAlert}
                          </div>
                        )} */}

                        {/* Trend Arrow Indicator */}
                        <div
                          style={{
                            position: "absolute",
                            top: "12px",
                            left: "12px",
                            zIndex: 50,
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            background: "rgba(0, 0, 0, 0.7)",
                            padding: "8px 12px",
                            borderRadius: "8px",
                            backdropFilter: "blur(4px)",
                          }}
                        >
                          <div
                            style={{
                              fontSize: isMobile ? "16px" : "20px",
                              transition: "transform 0.3s ease",
                              transform:
                                priceTrend === "up"
                                  ? "rotate(-45deg)"
                                  : priceTrend === "down"
                                    ? "rotate(45deg)"
                                    : "rotate(0deg)",
                            }}
                          >
                            {priceTrend === "up"
                              ? "🚀"
                              : priceTrend === "down"
                                ? "📉"
                                : "⚡"}
                          </div>
                          <div
                            style={{
                              fontSize: isMobile ? "11px" : "12px",
                              color:
                                lastPriceChange >= 0 ? "#22c55e" : "#ef4444",
                              fontWeight: 600,
                              fontFamily: "monospace",
                            }}
                          >
                            {lastPriceChange >= 0 ? "+" : ""}
                            {lastPriceChange.toFixed(2)}
                          </div>
                        </div>

                        {/* The Chart */}
                        <div
                          ref={chartRef}
                          style={{
                            width: "100%",
                            height: isMobile ? "280px" : "420px",
                            borderRadius: "12px",
                            overflow: "hidden",
                            background:
                              "linear-gradient(180deg, #050508 0%, #0a0a0f 100%)",
                            border: pulseEffect
                              ? `2px solid ${priceTrend === "up" ? "#22c55e" : "#ef4444"}`
                              : "1px solid rgba(139, 92, 246, 0.2)",
                            boxShadow: pulseEffect
                              ? `0 0 30px ${priceTrend === "up" ? "rgba(34, 197, 94, 0.4)" : "rgba(239, 68, 68, 0.4)"}, inset 0 0 60px ${priceTrend === "up" ? "rgba(34, 197, 94, 0.1)" : "rgba(239, 68, 68, 0.1)"}`
                              : "0 4px 24px rgba(0, 0, 0, 0.4), inset 0 0 40px rgba(139, 92, 246, 0.05)",
                            transition:
                              "border 0.3s ease, box-shadow 0.3s ease",
                          }}
                        />

                        {/* Scan Line Effect */}
                        <div
                          style={{
                            position: "absolute",
                            top: 0,
                            left: 0,
                            right: 0,
                            bottom: 0,
                            pointerEvents: "none",
                            background:
                              "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(139, 92, 246, 0.02) 2px, rgba(139, 92, 246, 0.02) 4px)",
                            borderRadius: "12px",
                            overflow: "hidden",
                          }}
                        />
                      </div>

                      {/* Epic CSS Animations */}
                      <style jsx>{`
                        @keyframes epicPulse {
                          0% {
                            transform: translate(-50%, -50%) scale(0.8);
                            opacity: 0;
                          }
                          50% {
                            transform: translate(-50%, -50%) scale(1.2);
                            opacity: 1;
                          }
                          100% {
                            transform: translate(-50%, -50%) scale(1);
                            opacity: 1;
                          }
                        }
                        @keyframes urgentPulse {
                          0%,
                          100% {
                            opacity: 1;
                            transform: scale(1);
                          }
                          50% {
                            opacity: 0.8;
                            transform: scale(1.05);
                          }
                        }
                        @keyframes glowPulse {
                          0%,
                          100% {
                            box-shadow: 0 0 20px rgba(139, 92, 246, 0.3);
                          }
                          50% {
                            box-shadow: 0 0 40px rgba(139, 92, 246, 0.6);
                          }
                        }
                        @keyframes celebrationBounce {
                          0%,
                          100% {
                            transform: translate(-50%, -50%) scale(1);
                          }
                          25% {
                            transform: translate(-50%, -50%) scale(1.1)
                              rotate(-3deg);
                          }
                          50% {
                            transform: translate(-50%, -50%) scale(1.2)
                              rotate(3deg);
                          }
                          75% {
                            transform: translate(-50%, -50%) scale(1.1)
                              rotate(-2deg);
                          }
                        }
                        @keyframes hypePulse {
                          0%,
                          100% {
                            opacity: 0.8;
                          }
                          50% {
                            opacity: 1;
                          }
                        }
                      `}</style>

                      {/* Celebration Overlay */}
                      {celebration && (
                        <div
                          style={{
                            position: "fixed",
                            top: "30%",
                            left: "50%",
                            transform: "translate(-50%, -50%)",
                            zIndex: 1000,
                            background:
                              "linear-gradient(135deg, rgba(34, 197, 94, 0.9), rgba(16, 185, 129, 0.9))",
                            padding: isMobile ? "20px 32px" : "24px 48px",
                            borderRadius: "16px",
                            border: "3px solid #22c55e",
                            boxShadow:
                              "0 0 60px rgba(34, 197, 94, 0.6), 0 0 120px rgba(34, 197, 94, 0.3)",
                            animation: "celebrationBounce 0.5s ease-out",
                            pointerEvents: "none",
                          }}
                        >
                          <div
                            style={{
                              fontSize: isMobile ? "24px" : "32px",
                              fontWeight: 900,
                              color: "#ffffff",
                              textShadow: "2px 2px 4px rgba(0, 0, 0, 0.3)",
                              display: "flex",
                              alignItems: "center",
                              gap: "12px",
                            }}
                          >
                            <span>🎉</span>
                            {celebration}
                            <span>🚀</span>
                          </div>
                        </div>
                      )}

                      {/* PnL Hype Meter */}
                      {currentRoom.phase === "trading" && playerState && (
                        <div
                          style={{
                            padding: "16px",
                            background:
                              "linear-gradient(135deg, rgba(15, 15, 20, 0.9), rgba(25, 25, 35, 0.9))",
                            borderRadius: "12px",
                            border:
                              hypeLevel > 50
                                ? "1px solid rgba(34, 197, 94, 0.5)"
                                : "1px solid rgba(63, 63, 70, 0.3)",
                            marginBottom: "12px",
                            boxShadow:
                              hypeLevel > 70
                                ? "0 0 30px rgba(34, 197, 94, 0.3), inset 0 0 20px rgba(34, 197, 94, 0.1)"
                                : "none",
                            transition: "all 0.5s ease",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              marginBottom: "10px",
                            }}
                          >
                            <div
                              style={{
                                fontSize: "12px",
                                color: "#71717a",
                                textTransform: "uppercase",
                                letterSpacing: "1px",
                                display: "flex",
                                alignItems: "center",
                                gap: "6px",
                              }}
                            >
                              <span style={{ fontSize: "16px" }}>🔥</span>
                              HYPE METER
                            </div>
                            <div
                              style={{
                                fontSize: "14px",
                                fontWeight: 700,
                                fontFamily: "monospace",
                                color:
                                  hypeLevel > 70
                                    ? "#22c55e"
                                    : hypeLevel > 40
                                      ? "#eab308"
                                      : "#71717a",
                                animation:
                                  hypeLevel > 50
                                    ? "hypePulse 1s infinite"
                                    : "none",
                              }}
                            >
                              {Math.round(hypeLevel)}%
                            </div>
                          </div>
                          <div
                            style={{
                              width: "100%",
                              height: "12px",
                              background: "rgba(39, 39, 42, 0.5)",
                              borderRadius: "6px",
                              overflow: "hidden",
                              position: "relative",
                            }}
                          >
                            <div
                              style={{
                                position: "absolute",
                                left: 0,
                                top: 0,
                                height: "100%",
                                width: `${hypeLevel}%`,
                                background:
                                  hypeLevel > 70
                                    ? "linear-gradient(90deg, #22c55e, #10b981, #22c55e)"
                                    : hypeLevel > 40
                                      ? "linear-gradient(90deg, #eab308, #fbbf24)"
                                      : "linear-gradient(90deg, #a855f7, #8b5cf6)",
                                borderRadius: "6px",
                                transition:
                                  "width 0.5s ease, background 0.5s ease",
                                boxShadow:
                                  hypeLevel > 50
                                    ? `0 0 15px ${hypeLevel > 70 ? "rgba(34, 197, 94, 0.6)" : "rgba(234, 179, 8, 0.6)"}`
                                    : "none",
                              }}
                            />
                            {hypeLevel > 70 && (
                              <>
                                <div
                                  style={{
                                    position: "absolute",
                                    left: `${hypeLevel - 2}%`,
                                    top: "50%",
                                    transform: "translateY(-50%)",
                                    width: "4px",
                                    height: "16px",
                                    background: "#ffffff",
                                    borderRadius: "2px",
                                    boxShadow:
                                      "0 0 10px rgba(255, 255, 255, 0.8)",
                                  }}
                                />
                              </>
                            )}
                          </div>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              marginTop: "8px",
                              fontSize: "11px",
                              color: "#52525b",
                            }}
                          >
                            <span>COLD</span>
                            <span>WARMING UP</span>
                            <span>ON FIRE</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {currentRoom.phase === "trading" && playerState && (
                      <div style={cardStyle}>
                        <h3
                          style={{
                            fontSize: "18px",
                            fontWeight: 600,
                            marginBottom: "16px",
                          }}
                        >
                          Trade
                        </h3>

                        {/* Elegant Buy/Sell Toggle */}
                        <div
                          style={{
                            display: "flex",
                            gap: "8px",
                            marginBottom: "16px",
                            background: "rgba(39, 39, 42, 0.5)",
                            borderRadius: "12px",
                            padding: "4px",
                          }}
                        >
                          <button
                            onClick={() => setTradeMode("buy")}
                            style={{
                              flex: 1,
                              padding: "12px",
                              border: "none",
                              borderRadius: "8px",
                              background: tradeMode === "buy"
                                ? "linear-gradient(135deg, #22c55e, #16a34a)"
                                : "transparent",
                              color: tradeMode === "buy" ? "#fff" : "#71717a",
                              fontWeight: 700,
                              fontSize: "15px",
                              cursor: "pointer",
                              transition: "all 0.2s ease",
                              boxShadow: tradeMode === "buy"
                                ? "0 4px 12px rgba(34, 197, 94, 0.3)"
                                : "none",
                            }}
                          >
                            Buy
                          </button>
                          <button
                            onClick={() => setTradeMode("sell")}
                            style={{
                              flex: 1,
                              padding: "12px",
                              border: "none",
                              borderRadius: "8px",
                              background: tradeMode === "sell"
                                ? "linear-gradient(135deg, #ef4444, #dc2626)"
                                : "transparent",
                              color: tradeMode === "sell" ? "#fff" : "#71717a",
                              fontWeight: 700,
                              fontSize: "15px",
                              cursor: "pointer",
                              transition: "all 0.2s ease",
                              boxShadow: tradeMode === "sell"
                                ? "0 4px 12px rgba(239, 68, 68, 0.3)"
                                : "none",
                            }}
                          >
                            Sell
                          </button>
                        </div>

                        {/* Amount Input + Single Action Button */}
                        <div
                          style={{
                            display: "flex",
                            gap: "12px",
                            marginBottom: "12px",
                          }}
                        >
                          <input
                            type="number"
                            placeholder="Amount"
                            value={tradeAmount}
                            onChange={(e) => setTradeAmount(e.target.value)}
                            style={{
                              ...inputStyle,
                              flex: 1,
                            }}
                          />
                          <button
                            style={{
                              ...buttonPrimaryStyle,
                              background: tradeMode === "buy"
                                ? "linear-gradient(135deg, #22c55e, #16a34a)"
                                : "linear-gradient(135deg, #ef4444, #dc2626)",
                              minWidth: "100px",
                              boxShadow: tradeMode === "buy"
                                ? "0 4px 16px rgba(34, 197, 94, 0.4)"
                                : "0 4px 16px rgba(239, 68, 68, 0.4)",
                            }}
                            onClick={() => executeTrade(tradeMode)}
                          >
                            {tradeMode === "buy" ? "BUY" : "SELL"}
                          </button>
                        </div>

                        {/* Smart Percentage Buttons */}
                        <div
                          style={{
                            marginBottom: isMobile ? "16px" : "20px",
                            display: "flex",
                            gap: "8px",
                            flexWrap: "wrap",
                          }}
                        >
                          {[10, 25, 50, 100].map((pct) => (
                            <button
                              key={pct}
                              onClick={() => {
                                const baseAmount = tradeMode === "buy"
                                  ? (playerState?.igp_balance || 0)
                                  : (playerState?.asset_holdings || 0);
                                setTradeAmount(
                                  ((baseAmount * pct) / 100).toFixed(2)
                                );
                              }}
                              style={{
                                padding: isMobile ? "6px 10px" : "8px 12px",
                                borderRadius: "6px",
                                border: `1px solid ${tradeMode === "buy" ? "rgba(34, 197, 94, 0.3)" : "rgba(239, 68, 68, 0.3)"}`,
                                background: tradeMode === "buy"
                                  ? "rgba(34, 197, 94, 0.1)"
                                  : "rgba(239, 68, 68, 0.1)",
                                color: tradeMode === "buy" ? "#22c55e" : "#ef4444",
                                cursor: "pointer",
                                fontSize: isMobile ? "12px" : "14px",
                                fontWeight: 600,
                                flex: isMobile ? "1" : undefined,
                                transition: "all 0.2s ease",
                              }}
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>

                        {/* Stats Grid */}
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: isMobile
                              ? "repeat(2, 1fr)"
                              : "repeat(4, 1fr)",
                            gap: isMobile ? "8px" : "12px",
                            marginBottom: isMobile ? "12px" : "16px",
                          }}
                        >
                          <div
                            style={{
                              padding: isMobile ? "10px" : "12px",
                              background: "rgba(39, 39, 42, 0.5)",
                              borderRadius: "10px",
                            }}
                          >
                            <div
                              style={{
                                color: "#71717a",
                                fontSize: isMobile ? "11px" : "12px",
                              }}
                            >
                              IGP Balance
                            </div>
                            <div
                              style={{
                                fontSize: isMobile ? "15px" : "18px",
                                fontWeight: 600,
                                color: "#22c55e",
                              }}
                            >
                              {(playerState.igp_balance || 0).toFixed(
                                isMobile ? 0 : 2,
                              )}
                            </div>
                          </div>
                          <div
                            style={{
                              padding: isMobile ? "10px" : "12px",
                              background: "rgba(39, 39, 42, 0.5)",
                              borderRadius: "10px",
                            }}
                          >
                            <div
                              style={{
                                color: "#71717a",
                                fontSize: isMobile ? "11px" : "12px",
                              }}
                            >
                              Asset Holdings
                            </div>
                            <div
                              style={{
                                fontSize: isMobile ? "15px" : "18px",
                                fontWeight: 600,
                                color: "#eab308",
                              }}
                            >
                              {(playerState.asset_holdings || 0).toFixed(
                                isMobile ? 2 : 4,
                              )}
                            </div>
                          </div>
                          <div
                            style={{
                              padding: isMobile ? "10px" : "12px",
                              background: "rgba(39, 39, 42, 0.5)",
                              borderRadius: "10px",
                            }}
                          >
                            <div
                              style={{
                                color: "#71717a",
                                fontSize: isMobile ? "11px" : "12px",
                              }}
                            >
                              Avg Buy Price
                            </div>
                            <div
                              style={{
                                fontSize: isMobile ? "15px" : "18px",
                                fontWeight: 600,
                                color: "#3b82f6",
                              }}
                            >
                              $
                              {(playerState.total_cost_basis &&
                              playerState.asset_holdings
                                ? playerState.total_cost_basis /
                                  playerState.asset_holdings
                                : 0
                              ).toFixed(2)}
                            </div>
                          </div>
                          <div
                            style={{
                              padding: isMobile ? "10px" : "12px",
                              background: "rgba(39, 39, 42, 0.5)",
                              borderRadius: "10px",
                            }}
                          >
                            <div
                              style={{
                                color: "#71717a",
                                fontSize: isMobile ? "11px" : "12px",
                              }}
                            >
                              Portfolio Value
                            </div>
                            <div
                              style={{
                                fontSize: isMobile ? "15px" : "18px",
                                fontWeight: 600,
                                color: "#a855f7",
                              }}
                            >
                              {(
                                (playerState.igp_balance || 0) +
                                (playerState.asset_holdings || 0) *
                                  (Number(currentRoom.current_price) || 0)
                              ).toFixed(isMobile ? 0 : 2)}
                            </div>
                          </div>
                        </div>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: isMobile
                              ? "repeat(2, 1fr)"
                              : "repeat(4, 1fr)",
                            gap: isMobile ? "8px" : "12px",
                          }}
                        >
                          <div
                            style={{
                              padding: isMobile ? "10px" : "12px",
                              background: "rgba(39, 39, 42, 0.5)",
                              borderRadius: "10px",
                            }}
                          >
                            <div
                              style={{
                                color: "#71717a",
                                fontSize: isMobile ? "11px" : "12px",
                              }}
                            >
                              Unrealized P&L
                            </div>
                            <div
                              style={{
                                fontSize: "18px",
                                fontWeight: 600,
                                color: (() => {
                                  const avgPrice =
                                    playerState.total_cost_basis &&
                                    playerState.asset_holdings
                                      ? playerState.total_cost_basis /
                                        playerState.asset_holdings
                                      : 0;
                                  const pnl =
                                    (playerState.asset_holdings || 0) *
                                    ((Number(currentRoom.current_price) || 0) -
                                      avgPrice);
                                  return pnl >= 0 ? "#22c55e" : "#ef4444";
                                })(),
                              }}
                            >
                              {(() => {
                                const avgPrice =
                                  playerState.total_cost_basis &&
                                  playerState.asset_holdings
                                    ? playerState.total_cost_basis /
                                      playerState.asset_holdings
                                    : 0;
                                const pnl =
                                  (playerState.asset_holdings || 0) *
                                  ((Number(currentRoom.current_price) || 0) -
                                    avgPrice);
                                return (pnl >= 0 ? "+" : "") + pnl.toFixed(2);
                              })()}
                            </div>
                          </div>
                          <div
                            style={{
                              padding: "12px",
                              background: "rgba(39, 39, 42, 0.5)",
                              borderRadius: "10px",
                            }}
                          >
                            <div style={{ color: "#71717a", fontSize: "12px" }}>
                              Total P&L
                            </div>
                            <div
                              style={{
                                fontSize: "18px",
                                fontWeight: 600,
                                color: (() => {
                                  const portfolioValue =
                                    (playerState.igp_balance || 0) +
                                    (playerState.asset_holdings || 0) *
                                      (Number(currentRoom.current_price) || 0);
                                  const pnl = portfolioValue - 10000;
                                  return pnl >= 0 ? "#22c55e" : "#ef4444";
                                })(),
                              }}
                            >
                              {(() => {
                                const portfolioValue =
                                  (playerState.igp_balance || 0) +
                                  (playerState.asset_holdings || 0) *
                                    (Number(currentRoom.current_price) || 0);
                                const pnl = portfolioValue - 10000;
                                return (pnl >= 0 ? "+" : "") + pnl.toFixed(2);
                              })()}
                            </div>
                          </div>
                          <div
                            style={{
                              padding: "12px",
                              background: "rgba(39, 39, 42, 0.5)",
                              borderRadius: "10px",
                            }}
                          >
                            <div style={{ color: "#71717a", fontSize: "12px" }}>
                              Total Trades
                            </div>
                            <div
                              style={{
                                fontSize: "18px",
                                fontWeight: 600,
                                color: "#f97316",
                              }}
                            >
                              {playerState.total_trades || 0}
                            </div>
                          </div>
                          <div
                            style={{
                              padding: "12px",
                              background: "rgba(39, 39, 42, 0.5)",
                              borderRadius: "10px",
                            }}
                          >
                            <div style={{ color: "#71717a", fontSize: "12px" }}>
                              Buys / Sells
                            </div>
                            <div style={{ fontSize: "18px", fontWeight: 600 }}>
                              <span style={{ color: "#22c55e" }}>
                                {playerState.total_buys || 0}
                              </span>
                              <span style={{ color: "#71717a" }}> / </span>
                              <span style={{ color: "#ef4444" }}>
                                {playerState.total_sells || 0}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {currentRoom.phase === "finished" &&
                      currentRoom.winners && (
                        <div style={cardStyle}>
                          <h3
                            style={{
                              fontSize: "18px",
                              fontWeight: 600,
                              marginBottom: "16px",
                            }}
                          >
                            Winners
                          </h3>
                          <div style={{ display: "grid", gap: "12px" }}>
                            {currentRoom.winners.map(
                              (winner: any, i: number) => (
                                <div
                                  key={i}
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    padding: "16px",
                                    background:
                                      winner.username === user?.username
                                        ? "rgba(34, 197, 94, 0.1)"
                                        : "rgba(39, 39, 42, 0.5)",
                                    border:
                                      winner.username === user?.username
                                        ? "1px solid rgba(34, 197, 94, 0.3)"
                                        : "1px solid rgba(63, 63, 70, 0.3)",
                                    borderRadius: "10px",
                                  }}
                                >
                                  <div
                                    style={{
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "12px",
                                    }}
                                  >
                                    <div
                                      style={{
                                        width: "32px",
                                        height: "32px",
                                        borderRadius: "50%",
                                        background:
                                          i === 0
                                            ? "#fbbf24"
                                            : i === 1
                                              ? "#9ca3af"
                                              : i === 2
                                                ? "#b45309"
                                                : "#52525b",
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        fontWeight: 700,
                                        color: "#000",
                                      }}
                                    >
                                      {winner.rank}
                                    </div>
                                    <div>
                                      <div style={{ fontWeight: 600 }}>
                                        {winner.username}
                                      </div>
                                      <div
                                        style={{
                                          fontSize: "14px",
                                          color: "#71717a",
                                        }}
                                      >
                                        P&L:{" "}
                                        {(Number(winner.pnl_percent) || 0) >= 0
                                          ? "+"
                                          : ""}
                                        {(
                                          Number(winner.pnl_percent) || 0
                                        ).toFixed(2)}
                                        %
                                      </div>
                                    </div>
                                  </div>
                                  <div style={{ textAlign: "right" }}>
                                    <div
                                      style={{
                                        color: "#22c55e",
                                        fontWeight: 700,
                                        fontSize: "18px",
                                      }}
                                    >
                                      +$
                                      {(Number(winner.prize_usdx) || 0).toFixed(
                                        2,
                                      )}
                                    </div>
                                    <div
                                      style={{
                                        fontSize: "14px",
                                        color: "#71717a",
                                      }}
                                    >
                                      USDx
                                    </div>
                                  </div>
                                </div>
                              ),
                            )}
                          </div>
                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "1fr 1fr",
                              gap: "12px",
                              marginTop: "16px",
                            }}
                          >
                            <button
                              style={{
                                ...buttonPrimaryStyle,
                                background:
                                  "linear-gradient(135deg, rgba(168, 85, 247, 0.8), rgba(139, 92, 246, 0.8))",
                              }}
                              onClick={() => setShowShareCard(true)}
                            >
                              🔥 Share Stats
                            </button>
                            <button
                              style={buttonSecondaryStyle}
                              onClick={() => {
                                setView("lobby");
                                setCurrentRoom(null);
                                setIsHost(false);
                                wsRef.current?.close();
                                stopPolling();
                              }}
                            >
                              Back to Lobby
                            </button>
                          </div>
                        </div>
                      )}
                  </div>

                  <div style={cardStyle}>
                    <h3
                      style={{
                        fontSize: "18px",
                        fontWeight: 600,
                        marginBottom: "16px",
                      }}
                    >
                      Leaderboard
                    </h3>
                    <div style={{ display: "grid", gap: "8px" }}>
                      {leaderboard.map((player, i) => (
                        <div
                          key={player.username}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "12px",
                            background:
                              player.username === user?.username
                                ? "rgba(34, 197, 94, 0.1)"
                                : "rgba(39, 39, 42, 0.3)",
                            border:
                              player.username === user?.username
                                ? "1px solid rgba(34, 197, 94, 0.3)"
                                : "1px solid transparent",
                            borderRadius: "8px",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                            }}
                          >
                            <span
                              style={{
                                width: "24px",
                                height: "24px",
                                borderRadius: "50%",
                                background:
                                  i < 3
                                    ? ["#fbbf24", "#9ca3af", "#b45309"][i]
                                    : "#52525b",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                fontSize: "12px",
                                fontWeight: 700,
                                color: "#000",
                              }}
                            >
                              {i + 1}
                            </span>
                            <span
                              style={{
                                fontSize: "14px",
                                fontWeight:
                                  player.username === user?.username
                                    ? 600
                                    : 400,
                              }}
                            >
                              {player.username}
                            </span>
                          </div>
                          <div style={{ textAlign: "right" }}>
                            <div style={{ fontSize: "14px", fontWeight: 600 }}>
                              {(Number(player.portfolio_value) || 0).toFixed(0)}
                            </div>
                            <div
                              style={{
                                fontSize: "12px",
                                color:
                                  (Number(player.pnl) || 0) >= 0
                                    ? "#22c55e"
                                    : "#ef4444",
                              }}
                            >
                              {(Number(player.pnl) || 0) >= 0 ? "+" : ""}
                              {(Number(player.pnl_percent) || 0).toFixed(1)}%
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {view === "spectate" && spectatorData && (
          <div style={{ animation: "fadeIn 0.3s ease-out" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "24px",
              }}
            >
              <div
                style={{ display: "flex", alignItems: "center", gap: "16px" }}
              >
                <button
                  onClick={() => {
                    setView("lobby");
                    setSpectatingRoom(null);
                    setSpectatorData(null);
                  }}
                  style={{
                    ...buttonSecondaryStyle,
                    padding: "8px 16px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  ← Back
                </button>
                <h2
                  style={{
                    fontSize: isMobile ? "20px" : "24px",
                    fontWeight: 700,
                    margin: 0,
                  }}
                >
                  Spectating Room {spectatorData.room_id}
                </h2>
                <span
                  style={{
                    fontSize: "12px",
                    padding: "4px 12px",
                    borderRadius: "6px",
                    background:
                      spectatorData.phase === "countdown"
                        ? "rgba(251, 191, 36, 0.2)"
                        : spectatorData.phase === "finished"
                          ? "rgba(168, 85, 247, 0.2)"
                          : "rgba(239, 68, 68, 0.2)",
                    color:
                      spectatorData.phase === "countdown"
                        ? "#fbbf24"
                        : spectatorData.phase === "finished"
                          ? "#a855f7"
                          : "#ef4444",
                    fontWeight: 600,
                    textTransform: "uppercase",
                  }}
                >
                  {spectatorData.phase === "countdown"
                    ? "Starting"
                    : spectatorData.phase === "finished"
                      ? "Finished"
                      : "Live"}
                </span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "14px",
                  color: "#a1a1aa",
                }}
              >
                <div
                  style={{
                    width: "10px",
                    height: "10px",
                    borderRadius: "50%",
                    background: "#ef4444",
                    animation:
                      spectatorData.phase === "trading"
                        ? "pulse 1.5s infinite"
                        : "none",
                  }}
                />
                SPECTATOR MODE
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: isMobile ? "1fr" : "1fr 320px",
                gap: "24px",
              }}
            >
              <div style={cardStyle}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "20px",
                  }}
                >
                  <div>
                    <span
                      style={{
                        fontSize: isMobile ? "28px" : "36px",
                        fontWeight: 700,
                        color:
                          spectatorData.current_price >= 100
                            ? "#22c55e"
                            : "#ef4444",
                      }}
                    >
                      ${(spectatorData.current_price || 100).toFixed(2)}
                    </span>
                    <span
                      style={{
                        color: spectatorData.arena_slug ? "#a78bfa" : "#71717a",
                        marginLeft: "8px",
                        fontSize: "14px",
                        fontWeight: spectatorData.arena_slug ? 600 : 400,
                      }}
                    >
                      {spectatorData.trading_pair || "ITC/IGP"}
                    </span>
                  </div>
                  {spectatorData.phase === "trading" && (
                    <div
                      style={{
                        padding: "10px 20px",
                        background: "rgba(239, 68, 68, 0.1)",
                        border: "1px solid rgba(239, 68, 68, 0.3)",
                        borderRadius: "10px",
                        color: "#ef4444",
                        fontWeight: 700,
                        fontSize: "20px",
                      }}
                    >
                      {Math.floor((spectatorData.time_remaining || 0) / 60)}:
                      {((spectatorData.time_remaining || 0) % 60)
                        .toString()
                        .padStart(2, "0")}
                    </div>
                  )}
                  {spectatorData.phase === "finished" && (
                    <div
                      style={{
                        padding: "10px 20px",
                        background: "rgba(168, 85, 247, 0.1)",
                        border: "1px solid rgba(168, 85, 247, 0.3)",
                        borderRadius: "10px",
                        color: "#a855f7",
                        fontWeight: 700,
                        fontSize: "16px",
                      }}
                    >
                      GAME OVER
                    </div>
                  )}
                </div>

                <div
                  style={{
                    height: isMobile ? "200px" : "300px",
                    background: "#0a0a0f",
                    borderRadius: "12px",
                    border: "1px solid rgba(34, 197, 94, 0.2)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: "20px",
                    overflow: "hidden",
                    position: "relative",
                  }}
                >
                  {(() => {
                    const prices =
                      spectatorData.price_history?.map((p: any) => p.price) ||
                      [];
                    if (prices.length < 2)
                      return (
                        <div style={{ color: "#71717a" }}>
                          Waiting for price data...
                        </div>
                      );

                    const high = Math.max(...prices);
                    const low = Math.min(...prices);
                    const range = high - low || 1;
                    const isUp = prices[prices.length - 1] >= prices[0];
                    const w = 1000;
                    const h = 300;
                    const padding = 10;

                    const points = prices.map((p: number, i: number) => ({
                      x:
                        padding + (i / (prices.length - 1)) * (w - 2 * padding),
                      y: padding + ((high - p) / range) * (h - 2 * padding),
                    }));

                    const linePath = points
                      .map(
                        (pt: { x: number; y: number }, i: number) =>
                          `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`,
                      )
                      .join(" ");

                    const areaPath = `${linePath} L${w - padding},${h - padding} L${padding},${h - padding} Z`;

                    return (
                      <svg
                        width="100%"
                        height="100%"
                        viewBox={`0 0 ${w} ${h}`}
                        preserveAspectRatio="none"
                        style={{ position: "absolute", top: 0, left: 0 }}
                      >
                        <defs>
                          <linearGradient
                            id="spectate-chart-grad"
                            x1="0%"
                            y1="0%"
                            x2="0%"
                            y2="100%"
                          >
                            <stop
                              offset="0%"
                              stopColor={isUp ? "#22c55e" : "#ef4444"}
                              stopOpacity="0.3"
                            />
                            <stop
                              offset="100%"
                              stopColor={isUp ? "#22c55e" : "#ef4444"}
                              stopOpacity="0"
                            />
                          </linearGradient>
                        </defs>
                        <path d={areaPath} fill="url(#spectate-chart-grad)" />
                        <path
                          d={linePath}
                          fill="none"
                          stroke={isUp ? "#22c55e" : "#ef4444"}
                          strokeWidth="3"
                        />
                      </svg>
                    );
                  })()}
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(4, 1fr)",
                    gap: "12px",
                  }}
                >
                  <div
                    style={{
                      padding: "12px",
                      background: "rgba(39, 39, 42, 0.5)",
                      borderRadius: "8px",
                      textAlign: "center",
                    }}
                  >
                    <div style={{ fontSize: "12px", color: "#71717a" }}>
                      Players
                    </div>
                    <div style={{ fontSize: "20px", fontWeight: 600 }}>
                      {spectatorData.player_count || 0}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: "12px",
                      background: "rgba(39, 39, 42, 0.5)",
                      borderRadius: "8px",
                      textAlign: "center",
                    }}
                  >
                    <div style={{ fontSize: "12px", color: "#71717a" }}>
                      Prize Pool
                    </div>
                    <div
                      style={{
                        fontSize: "20px",
                        fontWeight: 600,
                        color: "#22c55e",
                      }}
                    >
                      ${spectatorData.total_pot || 0}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: "12px",
                      background: "rgba(39, 39, 42, 0.5)",
                      borderRadius: "8px",
                      textAlign: "center",
                    }}
                  >
                    <div style={{ fontSize: "12px", color: "#71717a" }}>
                      High
                    </div>
                    <div
                      style={{
                        fontSize: "20px",
                        fontWeight: 600,
                        color: "#22c55e",
                      }}
                    >
                      $
                      {(spectatorData.price_history?.length > 0
                        ? Math.max(
                            ...spectatorData.price_history.map(
                              (p: any) => p.price,
                            ),
                          )
                        : 100
                      ).toFixed(2)}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: "12px",
                      background: "rgba(39, 39, 42, 0.5)",
                      borderRadius: "8px",
                      textAlign: "center",
                    }}
                  >
                    <div style={{ fontSize: "12px", color: "#71717a" }}>
                      Low
                    </div>
                    <div
                      style={{
                        fontSize: "20px",
                        fontWeight: 600,
                        color: "#ef4444",
                      }}
                    >
                      $
                      {(spectatorData.price_history?.length > 0
                        ? Math.min(
                            ...spectatorData.price_history.map(
                              (p: any) => p.price,
                            ),
                          )
                        : 100
                      ).toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>

              <div style={cardStyle}>
                <h3
                  style={{
                    fontSize: "18px",
                    fontWeight: 600,
                    marginBottom: "16px",
                  }}
                >
                  Leaderboard
                </h3>
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "8px",
                  }}
                >
                  {(spectatorData.leaderboard || []).map(
                    (player: any, i: number) => (
                      <div
                        key={player.username}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "12px",
                          background:
                            i < 3
                              ? `rgba(${i === 0 ? "251, 191, 36" : i === 1 ? "156, 163, 175" : "180, 83, 9"}, 0.1)`
                              : "rgba(39, 39, 42, 0.3)",
                          border:
                            i < 3
                              ? `1px solid rgba(${i === 0 ? "251, 191, 36" : i === 1 ? "156, 163, 175" : "180, 83, 9"}, 0.3)`
                              : "1px solid transparent",
                          borderRadius: "8px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "10px",
                          }}
                        >
                          <span
                            style={{
                              width: "28px",
                              height: "28px",
                              borderRadius: "50%",
                              background:
                                i < 3
                                  ? ["#fbbf24", "#9ca3af", "#b45309"][i]
                                  : "#52525b",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: "13px",
                              fontWeight: 700,
                              color: "#000",
                            }}
                          >
                            {i + 1}
                          </span>
                          <div>
                            <div style={{ fontSize: "14px", fontWeight: 500 }}>
                              {player.username}
                              {player.is_bot && (
                                <span
                                  style={{
                                    color: "#71717a",
                                    fontSize: "12px",
                                    marginLeft: "4px",
                                  }}
                                >
                                  (BOT)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontSize: "15px", fontWeight: 600 }}>
                            {(player.portfolio_value || 10000).toFixed(0)} IGP
                          </div>
                          <div
                            style={{
                              fontSize: "12px",
                              color:
                                (player.pnl_percent || 0) >= 0
                                  ? "#22c55e"
                                  : "#ef4444",
                            }}
                          >
                            {(player.pnl_percent || 0) >= 0 ? "+" : ""}
                            {(player.pnl_percent || 0).toFixed(1)}%
                          </div>
                        </div>
                      </div>
                    ),
                  )}
                </div>

                {spectatorData.phase === "finished" &&
                  spectatorData.winners?.length > 0 && (
                    <div
                      style={{
                        marginTop: "20px",
                        padding: "16px",
                        background: "rgba(34, 197, 94, 0.1)",
                        border: "1px solid rgba(34, 197, 94, 0.3)",
                        borderRadius: "10px",
                      }}
                    >
                      <h4
                        style={{
                          fontSize: "14px",
                          fontWeight: 600,
                          marginBottom: "12px",
                          color: "#22c55e",
                        }}
                      >
                        Prize Distribution
                      </h4>
                      {spectatorData.winners.map((winner: any, i: number) => (
                        <div
                          key={i}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            fontSize: "13px",
                            marginBottom: "6px",
                          }}
                        >
                          <span>{winner.username}</span>
                          <span style={{ color: "#22c55e", fontWeight: 600 }}>
                            ${(winner.prize || 0).toFixed(2)} USDx
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                {spectatorData.game_hash && (
                  <div
                    style={{
                      marginTop: "20px",
                      padding: "12px",
                      background: "rgba(168, 85, 247, 0.1)",
                      border: "1px solid rgba(168, 85, 247, 0.3)",
                      borderRadius: "8px",
                    }}
                  >
                    <div
                      style={{
                        fontSize: "12px",
                        color: "#a855f7",
                        marginBottom: "6px",
                        fontWeight: 600,
                      }}
                    >
                      Provably Fair
                    </div>
                    <div
                      style={{
                        fontSize: "11px",
                        color: "#71717a",
                        fontFamily: "monospace",
                        wordBreak: "break-all",
                      }}
                    >
                      {spectatorData.game_hash}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {showCreateArena && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0, 0, 0, 0.9)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            animation: "fadeIn 0.2s ease-out",
          }}
        >
          <div
            style={{
              background: "linear-gradient(135deg, #1a1a2e 0%, #0f0f1a 100%)",
              border: "2px solid #8b5cf6",
              borderRadius: "16px",
              padding: "32px",
              maxWidth: "480px",
              width: "90%",
              boxShadow:
                "0 0 60px rgba(139, 92, 246, 0.4), 0 0 120px rgba(139, 92, 246, 0.2), inset 0 1px 0 rgba(255,255,255,0.1)",
              animation: "scaleIn 0.3s ease-out",
            }}
          >
            <h2
              style={{
                fontSize: "24px",
                fontWeight: 700,
                background: "linear-gradient(135deg, #a78bfa 0%, #d946ef 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                marginBottom: "8px",
              }}
            >
              Create Your Arena
            </h2>
            <p
              style={{
                color: "#71717a",
                fontSize: "14px",
                marginBottom: "24px",
              }}
            >
              Earn 5% of every game played in your branded arena!
            </p>

            {arenaError && (
              <div
                style={{
                  padding: "12px",
                  background: "rgba(239, 68, 68, 0.1)",
                  border: "1px solid rgba(239, 68, 68, 0.3)",
                  borderRadius: "8px",
                  color: "#ef4444",
                  fontSize: "14px",
                  marginBottom: "16px",
                }}
              >
                {arenaError}
              </div>
            )}

            <div style={{ marginBottom: "16px" }}>
              <label
                style={{
                  display: "block",
                  fontSize: "13px",
                  color: "#a1a1aa",
                  marginBottom: "8px",
                }}
              >
                Arena Slug (3-10 alphanumeric characters)
              </label>
              <div
                style={{ display: "flex", alignItems: "center", gap: "8px" }}
              >
                <span
                  style={{
                    color: "#a78bfa",
                    fontWeight: 700,
                    fontSize: "16px",
                  }}
                >
                  IGP/
                </span>
                <input
                  type="text"
                  placeholder="MOONSHOT"
                  value={arenaSlug}
                  onChange={(e) =>
                    setArenaSlug(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9]/g, "")
                        .slice(0, 10),
                    )
                  }
                  style={{
                    ...inputStyle,
                    flex: 1,
                    textTransform: "uppercase",
                    fontWeight: 700,
                    letterSpacing: "1px",
                  }}
                  maxLength={10}
                />
              </div>
              <div
                style={{
                  fontSize: "12px",
                  color: arenaSlug.length >= 3 ? "#22c55e" : "#71717a",
                  marginTop: "4px",
                }}
              >
                {arenaSlug.length}/10 characters{" "}
                {arenaSlug.length < 3 && "(min 3)"}
              </div>
            </div>

            <div style={{ marginBottom: "24px" }}>
              <label
                style={{
                  display: "block",
                  fontSize: "13px",
                  color: "#a1a1aa",
                  marginBottom: "8px",
                }}
              >
                Description (optional)
              </label>
              <textarea
                placeholder="Welcome to my arena! Top traders only..."
                value={arenaDescription}
                onChange={(e) =>
                  setArenaDescription(e.target.value.slice(0, 200))
                }
                style={{
                  ...inputStyle,
                  width: "100%",
                  minHeight: "80px",
                  resize: "vertical",
                }}
                maxLength={200}
              />
              <div
                style={{
                  fontSize: "12px",
                  color: "#71717a",
                  marginTop: "4px",
                  textAlign: "right",
                }}
              >
                {arenaDescription.length}/200
              </div>
            </div>

            <div
              style={{
                padding: "12px",
                background: "rgba(34, 197, 94, 0.1)",
                border: "1px solid rgba(34, 197, 94, 0.3)",
                borderRadius: "8px",
                marginBottom: "24px",
              }}
            >
              <div
                style={{
                  fontSize: "13px",
                  color: "#22c55e",
                  fontWeight: 600,
                  marginBottom: "4px",
                }}
              >
                Your Earnings
              </div>
              <div style={{ fontSize: "12px", color: "#a1a1aa" }}>
                You'll receive 5% of every game's prize pool automatically
                credited to your USDx wallet.
              </div>
            </div>

            <div style={{ display: "flex", gap: "12px" }}>
              <button
                style={{ ...buttonSecondaryStyle, flex: 1 }}
                onClick={() => {
                  setShowCreateArena(false);
                  setArenaSlug("");
                  setArenaDescription("");
                  setArenaError("");
                }}
              >
                Cancel
              </button>
              <button
                style={{
                  ...buttonPrimaryStyle,
                  flex: 1,
                  background:
                    "linear-gradient(135deg, #8b5cf6 0%, #d946ef 100%)",
                  opacity: arenaSlug.length < 8 || creatingArena ? 0.5 : 1,
                }}
                onClick={createArena}
                disabled={arenaSlug.length < 8 || creatingArena}
              >
                {creatingArena ? "Creating..." : "Create Arena"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showLeaveConfirm && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0, 0, 0, 0.9)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            animation: "fadeIn 0.2s ease-out",
          }}
        >
          <div
            style={{
              background: "linear-gradient(135deg, #1a1a2e 0%, #0f0f1a 100%)",
              border: "2px solid #ef4444",
              borderRadius: "16px",
              padding: "32px",
              maxWidth: "420px",
              width: "90%",
              boxShadow:
                "0 0 60px rgba(239, 68, 68, 0.4), 0 0 120px rgba(239, 68, 68, 0.2), inset 0 1px 0 rgba(255,255,255,0.1)",
              textAlign: "center",
              animation: "scaleIn 0.3s ease-out",
            }}
          >
            <div
              style={{
                fontSize: "48px",
                marginBottom: "16px",
                filter: "drop-shadow(0 0 20px rgba(239, 68, 68, 0.8))",
              }}
            >
              ⚠️
            </div>
            <h2
              style={{
                fontSize: "28px",
                fontWeight: 800,
                color: "#ef4444",
                marginBottom: "16px",
                textTransform: "uppercase",
                letterSpacing: "2px",
                textShadow: "0 0 20px rgba(239, 68, 68, 0.6)",
              }}
            >
              ARE YOU SURE?
            </h2>
            <p
              style={{
                fontSize: "18px",
                color: "#fbbf24",
                marginBottom: "8px",
                fontWeight: 600,
              }}
            >
              You will forfeit your
            </p>
            <div
              style={{
                fontSize: "42px",
                fontWeight: 900,
                background:
                  "linear-gradient(135deg, #ef4444 0%, #dc2626 50%, #b91c1c 100%)",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                marginBottom: "8px",
                textShadow: "0 0 40px rgba(239, 68, 68, 0.5)",
              }}
            >
              $5 USDx
            </div>
            <p
              style={{
                fontSize: "16px",
                color: "#71717a",
                marginBottom: "24px",
              }}
            >
              Entry deposit - this cannot be recovered!
            </p>
            <p
              style={{
                fontSize: "14px",
                color: "#f97316",
                marginBottom: "24px",
                padding: "12px",
                background: "rgba(249, 115, 22, 0.1)",
                border: "1px solid rgba(249, 115, 22, 0.3)",
                borderRadius: "8px",
              }}
            >
              ⚡ The game will AUTO-START without you!
            </p>
            <div
              style={{ display: "flex", gap: "12px", justifyContent: "center" }}
            >
              <button
                onClick={() => setShowLeaveConfirm(false)}
                style={{
                  padding: "14px 28px",
                  fontSize: "16px",
                  fontWeight: 700,
                  background:
                    "linear-gradient(135deg, #22c55e 0%, #16a34a 100%)",
                  color: "#fff",
                  border: "none",
                  borderRadius: "10px",
                  cursor: "pointer",
                  textTransform: "uppercase",
                  letterSpacing: "1px",
                  boxShadow: "0 4px 20px rgba(34, 197, 94, 0.4)",
                }}
              >
                Stay & Play
              </button>
              <button
                onClick={leaveRoom}
                style={{
                  padding: "14px 28px",
                  fontSize: "16px",
                  fontWeight: 700,
                  background:
                    "linear-gradient(135deg, #dc2626 0%, #991b1b 100%)",
                  color: "#fff",
                  border: "none",
                  borderRadius: "10px",
                  cursor: "pointer",
                  textTransform: "uppercase",
                  letterSpacing: "1px",
                  boxShadow: "0 4px 20px rgba(220, 38, 38, 0.4)",
                }}
              >
                Leave & Forfeit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* EPIC Share Stats Card Modal */}
      {showShareCard && currentRoom && playerState && leaderboard.length > 0 && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: "rgba(0, 0, 0, 0.92)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "20px",
            backdropFilter: "blur(10px)",
            animation: "fadeIn 0.3s ease-out",
          }}
          onClick={() => setShowShareCard(false)}
        >
          <div
            style={{
              width: isMobile ? "100%" : "600px",
              maxWidth: "600px",
              background: "#0a0a0f",
              borderRadius: "20px",
              overflow: "hidden",
              boxShadow: "0 20px 60px rgba(0, 0, 0, 0.8)",
              animation: "scaleIn 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {(() => {
              const myStats = leaderboard.find(
                (p) => p.username === user?.username,
              );
              const pnl = myStats?.pnl || 0;
              const pnlPercent = myStats?.pnl_percent || 0;
              const rank = myStats?.rank || leaderboard.length;
              const portfolio = myStats?.portfolio_value || 10000;
              const isWinner = rank <= 3;
              const prices =
                currentRoom.price_history?.map((p: any) => p.price) || [];
              const isUp = prices.length > 1 ? prices[prices.length - 1] >= prices[0] : true;

              return (
                <>
                  {/* SVG Stats Card - Only this gets captured */}
                  <div ref={shareCardRef}>
                  <svg
                    width="100%"
                    height="100%"
                    viewBox="0 0 600 800"
                    style={{ display: "block" }}
                  >
                    <defs>
                      {/* Epic Gradients */}
                      <linearGradient
                        id="bgGrad"
                        x1="0%"
                        y1="0%"
                        x2="100%"
                        y2="100%"
                      >
                        <stop offset="0%" stopColor="#1a1a2e" />
                        <stop offset="50%" stopColor="#0a0a0f" />
                        <stop offset="100%" stopColor="#16213e" />
                      </linearGradient>
                      <linearGradient
                        id="winGrad"
                        x1="0%"
                        y1="0%"
                        x2="100%"
                        y2="100%"
                      >
                        <stop offset="0%" stopColor="#22c55e" />
                        <stop offset="100%" stopColor="#16a34a" />
                      </linearGradient>
                      <linearGradient
                        id="loseGrad"
                        x1="0%"
                        y1="0%"
                        x2="100%"
                        y2="100%"
                      >
                        <stop offset="0%" stopColor="#ef4444" />
                        <stop offset="100%" stopColor="#dc2626" />
                      </linearGradient>
                      <linearGradient
                        id="chartGrad"
                        x1="0%"
                        y1="0%"
                        x2="0%"
                        y2="100%"
                      >
                        <stop
                          offset="0%"
                          stopColor={isUp ? "#22c55e" : "#ef4444"}
                          stopOpacity="0.6"
                        />
                        <stop
                          offset="100%"
                          stopColor={isUp ? "#22c55e" : "#ef4444"}
                          stopOpacity="0"
                        />
                      </linearGradient>
                      <radialGradient id="glowGrad">
                        <stop offset="0%" stopColor="#a855f7" stopOpacity="0.4" />
                        <stop offset="100%" stopColor="#a855f7" stopOpacity="0" />
                      </radialGradient>
                    </defs>

                    {/* Background */}
                    <rect width="600" height="800" fill="url(#bgGrad)" />
                    
                    {/* Glow Effect */}
                    <circle cx="300" cy="150" r="200" fill="url(#glowGrad)" />

                    {/* Border Glow */}
                    <rect
                      x="2"
                      y="2"
                      width="596"
                      height="796"
                      fill="none"
                      stroke={pnl >= 0 ? "#22c55e" : "#ef4444"}
                      strokeWidth="4"
                      rx="20"
                      opacity="0.5"
                    />

                    {/* Header */}
                    <text
                      x="300"
                      y="60"
                      textAnchor="middle"
                      fill="#a855f7"
                      fontSize="42"
                      fontWeight="900"
                      letterSpacing="2"
                    >
                      iTRADE
                    </text>
                    <text
                      x="300"
                      y="90"
                      textAnchor="middle"
                      fill="#71717a"
                      fontSize="16"
                      fontWeight="600"
                    >
                      3 MIN TRADING COMPETITION
                    </text>

                    {/* Result Banner */}
                    <rect
                      x="50"
                      y="120"
                      width="500"
                      height="80"
                      fill={pnl >= 0 ? "url(#winGrad)" : "url(#loseGrad)"}
                      rx="12"
                      opacity="0.9"
                    />
                    <text
                      x="300"
                      y="150"
                      textAnchor="middle"
                      fill="#fff"
                      fontSize="32"
                      fontWeight="900"
                    >
                      {isWinner ? `🏆 RANK #${rank}` : `RANK #${rank}`}
                    </text>
                    <text
                      x="300"
                      y="182"
                      textAnchor="middle"
                      fill="#fff"
                      fontSize="28"
                      fontWeight="700"
                    >
                      {pnl >= 0 ? "+" : ""}
                      {pnlPercent.toFixed(1)}% P&L
                    </text>

                    {/* Mini Chart */}
                    {prices.length > 1 && (() => {
                      const high = Math.max(...prices);
                      const low = Math.min(...prices);
                      const range = high - low || 1;
                      const chartW = 500;
                      const chartH = 180;
                      const chartX = 50;
                      const chartY = 230;
                      const padding = 10;

                      const points = prices.map((p: number, i: number) => ({
                        x: chartX + padding + (i / (prices.length - 1)) * (chartW - 2 * padding),
                        y: chartY + padding + ((high - p) / range) * (chartH - 2 * padding),
                      }));

                      const linePath = points
                        .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x},${pt.y}`)
                        .join(" ");
                      const areaPath = `${linePath} L${chartX + chartW - padding},${chartY + chartH - padding} L${chartX + padding},${chartY + chartH - padding} Z`;

                      return (
                        <>
                          <rect
                            x={chartX}
                            y={chartY}
                            width={chartW}
                            height={chartH}
                            fill="#050508"
                            rx="12"
                            stroke="rgba(168, 85, 247, 0.3)"
                            strokeWidth="2"
                          />
                          <path d={areaPath} fill="url(#chartGrad)" />
                          <path
                            d={linePath}
                            fill="none"
                            stroke={isUp ? "#22c55e" : "#ef4444"}
                            strokeWidth="3"
                          />
                        </>
                      );
                    })()}

                    {/* Stats Grid */}
                    <rect
                      x="50"
                      y="440"
                      width="240"
                      height="100"
                      fill="rgba(39, 39, 42, 0.8)"
                      rx="12"
                      stroke="rgba(168, 85, 247, 0.3)"
                      strokeWidth="2"
                    />
                    <text
                      x="170"
                      y="470"
                      textAnchor="middle"
                      fill="#71717a"
                      fontSize="14"
                      fontWeight="600"
                    >
                      PORTFOLIO VALUE
                    </text>
                    <text
                      x="170"
                      y="510"
                      textAnchor="middle"
                      fill="#fff"
                      fontSize="32"
                      fontWeight="900"
                    >
                      {portfolio.toFixed(0)}
                    </text>
                    <text
                      x="170"
                      y="532"
                      textAnchor="middle"
                      fill="#a855f7"
                      fontSize="14"
                      fontWeight="600"
                    >
                      IGP
                    </text>

                    <rect
                      x="310"
                      y="440"
                      width="240"
                      height="100"
                      fill="rgba(39, 39, 42, 0.8)"
                      rx="12"
                      stroke="rgba(168, 85, 247, 0.3)"
                      strokeWidth="2"
                    />
                    <text
                      x="430"
                      y="470"
                      textAnchor="middle"
                      fill="#71717a"
                      fontSize="14"
                      fontWeight="600"
                    >
                      PROFIT/LOSS
                    </text>
                    <text
                      x="430"
                      y="510"
                      textAnchor="middle"
                      fill={pnl >= 0 ? "#22c55e" : "#ef4444"}
                      fontSize="32"
                      fontWeight="900"
                    >
                      {pnl >= 0 ? "+" : ""}${pnl.toFixed(0)}
                    </text>
                    <text
                      x="430"
                      y="532"
                      textAnchor="middle"
                      fill="#71717a"
                      fontSize="14"
                      fontWeight="600"
                    >
                      IGP
                    </text>

                    {/* Stats Row 2 */}
                    <rect
                      x="50"
                      y="560"
                      width="156"
                      height="80"
                      fill="rgba(39, 39, 42, 0.8)"
                      rx="12"
                      stroke="rgba(168, 85, 247, 0.3)"
                      strokeWidth="2"
                    />
                    <text
                      x="128"
                      y="585"
                      textAnchor="middle"
                      fill="#71717a"
                      fontSize="12"
                      fontWeight="600"
                    >
                      PLAYERS
                    </text>
                    <text
                      x="128"
                      y="618"
                      textAnchor="middle"
                      fill="#fff"
                      fontSize="24"
                      fontWeight="700"
                    >
                      {currentRoom.player_count}
                    </text>

                    <rect
                      x="222"
                      y="560"
                      width="156"
                      height="80"
                      fill="rgba(39, 39, 42, 0.8)"
                      rx="12"
                      stroke="rgba(168, 85, 247, 0.3)"
                      strokeWidth="2"
                    />
                    <text
                      x="300"
                      y="585"
                      textAnchor="middle"
                      fill="#71717a"
                      fontSize="12"
                      fontWeight="600"
                    >
                      TRADES
                    </text>
                    <text
                      x="300"
                      y="618"
                      textAnchor="middle"
                      fill="#f97316"
                      fontSize="24"
                      fontWeight="700"
                    >
                      {playerState?.total_trades || 0}
                    </text>

                    <rect
                      x="394"
                      y="560"
                      width="156"
                      height="80"
                      fill="rgba(39, 39, 42, 0.8)"
                      rx="12"
                      stroke="rgba(168, 85, 247, 0.3)"
                      strokeWidth="2"
                    />
                    <text
                      x="472"
                      y="585"
                      textAnchor="middle"
                      fill="#71717a"
                      fontSize="12"
                      fontWeight="600"
                    >
                      PRIZE POOL
                    </text>
                    <text
                      x="472"
                      y="618"
                      textAnchor="middle"
                      fill="#22c55e"
                      fontSize="20"
                      fontWeight="700"
                    >
                      ${currentRoom.total_pot.toFixed(0)}
                    </text>

                    {/* Call to Action */}
                    <rect
                      x="50"
                      y="670"
                      width="500"
                      height="70"
                      fill="rgba(168, 85, 247, 0.2)"
                      rx="12"
                      stroke="rgba(168, 85, 247, 0.5)"
                      strokeWidth="2"
                    />
                    <text
                      x="300"
                      y="700"
                      textAnchor="middle"
                      fill="#fff"
                      fontSize="20"
                      fontWeight="700"
                    >
                      Join the Action!
                    </text>
                    <text
                      x="300"
                      y="725"
                      textAnchor="middle"
                      fill="#a855f7"
                      fontSize="16"
                      fontWeight="600"
                    >
                      {typeof window !== "undefined" ? window.location.origin : ""}/itrade
                    </text>

                    {/* Footer */}
                    <text
                      x="300"
                      y="770"
                      textAnchor="middle"
                      fill="#52525b"
                      fontSize="12"
                      fontWeight="600"
                    >
                      Powered by iNEWS Platform
                    </text>
                  </svg>
                  </div>

                  {/* Action Buttons - Not captured in screenshot */}
                  <div
                    style={{
                      padding: "20px",
                      background: "#050508",
                      borderTop: "1px solid rgba(168, 85, 247, 0.2)",
                    }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)",
                        gap: "12px",
                        marginBottom: "12px",
                      }}
                    >
                      <button
                        onClick={async () => {
                          const shareText = `I just ${isWinner ? "WON 🏆" : "played"} a 3-min trading competition on iTRADE!\n\n📊 Rank: #${rank}\n💰 P&L: ${pnl >= 0 ? "+" : ""}${pnlPercent.toFixed(1)}%\n🎮 Portfolio: ${portfolio.toFixed(0)} IGP\n\nJoin the action! 🚀`;
                          const url = typeof window !== "undefined" ? `${window.location.origin}/itrade` : "";
                          const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(url)}`;
                          window.open(twitterUrl, "_blank", "noopener,noreferrer");
                          
                          if (shareCardRef.current) {
                            try {
                              const { default: html2canvas } = await import("html2canvas");
                              const canvas = await html2canvas(shareCardRef.current, { backgroundColor: "#0a0a0f", scale: 2 });
                              canvas.toBlob((blob) => {
                                if (blob) {
                                  const imageUrl = URL.createObjectURL(blob);
                                  const a = document.createElement("a");
                                  a.href = imageUrl;
                                  a.download = "itrade-stats.png";
                                  a.click();
                                  URL.revokeObjectURL(imageUrl);
                                }
                              });
                            } catch (err) {
                              console.error("Screenshot capture failed:", err);
                            }
                          }
                        }}
                        style={{
                          padding: "14px",
                          background: "linear-gradient(135deg, #1DA1F2, #0d8bd9)",
                          color: "#fff",
                          border: "none",
                          borderRadius: "10px",
                          fontWeight: 700,
                          cursor: "pointer",
                          fontSize: "16px",
                        }}
                      >
                        𝕏 Share to X
                      </button>
                      <button
                        onClick={async () => {
                          const shareText = `I just ${isWinner ? "WON 🏆" : "played"} a 3-min trading competition on iTRADE!\n\nRank: #${rank} | P&L: ${pnl >= 0 ? "+" : ""}${pnlPercent.toFixed(1)}% | Portfolio: ${portfolio.toFixed(0)} IGP\n\nJoin the action!`;
                          const url = typeof window !== "undefined" ? `${window.location.origin}/itrade` : "";
                          const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(shareText)}`;
                          window.open(telegramUrl, "_blank", "noopener,noreferrer");
                          
                          if (shareCardRef.current) {
                            try {
                              const { default: html2canvas } = await import("html2canvas");
                              const canvas = await html2canvas(shareCardRef.current, { backgroundColor: "#0a0a0f", scale: 2 });
                              canvas.toBlob((blob) => {
                                if (blob) {
                                  const imageUrl = URL.createObjectURL(blob);
                                  const a = document.createElement("a");
                                  a.href = imageUrl;
                                  a.download = "itrade-stats.png";
                                  a.click();
                                  URL.revokeObjectURL(imageUrl);
                                }
                              });
                            } catch (err) {
                              console.error("Screenshot capture failed:", err);
                            }
                          }
                        }}
                        style={{
                          padding: "14px",
                          background: "linear-gradient(135deg, #0088cc, #006699)",
                          color: "#fff",
                          border: "none",
                          borderRadius: "10px",
                          fontWeight: 700,
                          cursor: "pointer",
                          fontSize: "16px",
                        }}
                      >
                        ✈️ Share to TG
                      </button>
                      <button
                        onClick={async () => {
                          const url = typeof window !== "undefined" ? `${window.location.origin}/itrade` : "";
                          const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
                          window.open(facebookUrl, "_blank", "noopener,noreferrer");
                          
                          if (shareCardRef.current) {
                            try {
                              const { default: html2canvas } = await import("html2canvas");
                              const canvas = await html2canvas(shareCardRef.current, { backgroundColor: "#0a0a0f", scale: 2 });
                              canvas.toBlob((blob) => {
                                if (blob) {
                                  const imageUrl = URL.createObjectURL(blob);
                                  const a = document.createElement("a");
                                  a.href = imageUrl;
                                  a.download = "itrade-stats.png";
                                  a.click();
                                  URL.revokeObjectURL(imageUrl);
                                }
                              });
                            } catch (err) {
                              console.error("Screenshot capture failed:", err);
                            }
                          }
                        }}
                        style={{
                          padding: "14px",
                          background: "linear-gradient(135deg, #1877F2, #0d5dbf)",
                          color: "#fff",
                          border: "none",
                          borderRadius: "10px",
                          fontWeight: 700,
                          cursor: "pointer",
                          fontSize: "16px",
                        }}
                      >
                        📘 Share to FB
                      </button>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        gap: "12px",
                      }}
                    >
                      <button
                        onClick={async () => {
                          if (shareCardRef.current) {
                            try {
                              const { default: html2canvas } = await import("html2canvas");
                              const canvas = await html2canvas(shareCardRef.current, {
                                backgroundColor: "#0a0a0f",
                                scale: 2,
                              });
                              canvas.toBlob((blob) => {
                                if (blob) {
                                  const file = new File([blob], "itrade-stats.png", {
                                    type: "image/png",
                                  });
                                  if (navigator.share && navigator.canShare({ files: [file] })) {
                                    navigator.share({
                                      files: [file],
                                      title: `iTRADE: ${pnl >= 0 ? "+" : ""}${pnlPercent.toFixed(1)}% P&L`,
                                      text: `I just ${isWinner ? "WON" : "played"} a 3-min trading competition on iTRADE! Join now!`,
                                    });
                                  } else {
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement("a");
                                    a.href = url;
                                    a.download = "itrade-stats.png";
                                    a.click();
                                    URL.revokeObjectURL(url);
                                  }
                                }
                              });
                            } catch (err) {
                              console.error("Share failed:", err);
                            }
                          }
                        }}
                        style={{
                          flex: 1,
                          padding: "14px",
                          background: "linear-gradient(135deg, #a855f7, #8b5cf6)",
                          color: "#fff",
                          border: "none",
                          borderRadius: "10px",
                          fontWeight: 700,
                          cursor: "pointer",
                          fontSize: "16px",
                        }}
                      >
                        💾 Download Image
                      </button>
                      <button
                        onClick={() => setShowShareCard(false)}
                        style={{
                          padding: "14px 20px",
                          background: "transparent",
                          color: "#71717a",
                          border: "1px solid rgba(113, 113, 122, 0.3)",
                          borderRadius: "10px",
                          fontWeight: 700,
                          cursor: "pointer",
                          fontSize: "16px",
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <MobileBottomNav />

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes scaleIn { from { transform: scale(0.9); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        button:hover { opacity: 0.9; }
        button:disabled { opacity: 0.5; cursor: not-allowed; }
        input:focus { outline: none; border-color: rgba(34, 197, 94, 0.5); }
      `}</style>
    </div>
  );
}
