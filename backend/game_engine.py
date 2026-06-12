"""
Trading Arena Game Engine
Multiplayer trading competition with volatile price simulation
Up to 40 players compete to maximize liquidity through buy/sell decisions

Prize Distribution:
- 1st place: 30% of total pot
- 2nd place: 15% of total pot
- 3rd place: 10% of total pot
- 4th place: 5% of total pot
- 5th place: 5% of total pot
- Remaining 35% goes to house/treasury

Bot Players:
- Bots fill rooms to create activity
- Win rate is admin-configurable (default 51% win, 49% lose)
- Bots trade using AI with slight edge based on win rate
"""

import asyncio
import random
import math
import json
import uuid
import hashlib
import secrets
import time
from datetime import datetime, timedelta
from typing import Dict, List, Optional, Any
from dataclasses import dataclass, field, asdict
from enum import Enum

import redis.asyncio as aioredis
from news.atomic_balance import USDxCreatorBalanceManager


def generate_game_proof(room_id: str, started_at: str, player_count: int) -> tuple:
    """Generate provably fair seed and hash for game verification"""
    server_seed = secrets.token_hex(32)
    combined = f"{room_id}:{started_at}:{player_count}:{server_seed}"
    game_hash = hashlib.sha256(combined.encode()).hexdigest()
    return server_seed, game_hash

BOT_NAMES = [
    "CryptoKing", "MoonTrader", "DiamondHands", "WhaleWatcher", "BullRunner",
    "BearSlayer", "SatoshiFan", "BlockBuster", "ChainMaster", "TokenPro",
    "CoinHunter", "DeFiDuke", "YieldFarmer", "StakeHolder", "LiquidityLord",
    "MarketMaker", "TrendRider", "SwingKing", "ScalpMaster", "AlphaSeeker",
    "BetaTrader", "GammaGuru", "DeltaDon", "ThetaThief", "VegaViking",
    "RhoRaider", "SigmaSage", "OmegaOracle", "PumpPatrol", "DumpDefender",
    "HODLHero", "FOMOFighter", "FUDSlayer", "ATHChaser", "DipBuyer",
    "ResistanceBreaker", "SupportSeeker", "FibFinder", "MACDMaster", "RSIRider"
]


class GamePhase(str, Enum):
    LOBBY = "lobby"
    COUNTDOWN = "countdown"
    TRADING = "trading"
    FINISHED = "finished"


@dataclass
class Player:
    username: str
    igp_balance: float = 10000.0
    asset_holdings: float = 0.0
    joined_at: str = ""
    last_trade_at: str = ""
    is_bot: bool = False
    total_cost_basis: float = 0.0
    total_trades: int = 0
    total_buys: int = 0
    total_sells: int = 0
    trade_history: List[dict] = field(default_factory=list)
    
    def portfolio_value(self, current_price: float) -> float:
        return self.igp_balance + (self.asset_holdings * current_price)
    
    def avg_buy_price(self) -> float:
        if self.asset_holdings <= 0:
            return 0.0
        return self.total_cost_basis / self.asset_holdings if self.asset_holdings > 0 else 0.0
    
    def unrealized_pnl(self, current_price: float) -> float:
        if self.asset_holdings <= 0:
            return 0.0
        current_value = self.asset_holdings * current_price
        return current_value - self.total_cost_basis
    
    def unrealized_pnl_percent(self, current_price: float) -> float:
        if self.total_cost_basis <= 0:
            return 0.0
        return (self.unrealized_pnl(current_price) / self.total_cost_basis) * 100
    
    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class BotConfig:
    """Admin-configurable bot settings - max 10 bots per room so humans can join"""
    enabled: bool = True
    min_bots_per_room: int = 3
    max_bots_per_room: int = 8
    win_rate: float = 0.51
    trade_frequency: float = 0.3
    
    MAX_BOTS_ALLOWED: int = 10
    
    @classmethod
    def from_dict(cls, data: dict) -> 'BotConfig':
        return cls(
            enabled=data.get("enabled", True),
            min_bots_per_room=min(int(data.get("min_bots_per_room", 3)), 10),
            max_bots_per_room=min(int(data.get("max_bots_per_room", 8)), 10),
            win_rate=float(data.get("win_rate", 0.51)),
            trade_frequency=float(data.get("trade_frequency", 0.3))
        )
    
    def to_dict(self) -> dict:
        result = asdict(self)
        result["max_bots_per_room"] = min(result["max_bots_per_room"], 10)
        return result


@dataclass
class Trade:
    player: str
    action: str
    amount: float
    price: float
    timestamp: str
    igp_spent: float = 0.0
    igp_received: float = 0.0
    order_type: str = "market"


@dataclass
class LimitOrder:
    """Limit order that executes when price reaches target"""
    id: str
    player: str
    action: str  # "buy" or "sell"
    amount: float  # IGP for buy, assets for sell
    limit_price: float
    created_at: str
    status: str = "open"  # open, filled, cancelled, partial
    filled_amount: float = 0.0
    
    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class Arena:
    """
    Permanent Creator Arena - custom trading arenas owned by premium members
    
    Features:
    - Custom slug (3-10 alphanumeric chars) becomes permanent URL
    - Trading pair displays as IGP/[SLUG] instead of ITC/IGP
    - Creator earns 5% of every game's prize pool
    - Complete trading history preserved forever
    - Shareable and playable even when creator is offline
    """
    slug: str
    creator: str
    created_at: str
    total_games: int = 0
    total_volume: float = 0.0
    creator_earnings: float = 0.0
    last_game_at: str = ""
    description: str = ""
    is_active: bool = True
    
    CREATOR_FEE_PERCENT: float = 5.0
    MIN_SLUG_LENGTH: int = 3
    MAX_SLUG_LENGTH: int = 10
    
    @staticmethod
    def validate_slug(slug: str) -> tuple:
        """Validate slug format - returns (valid: bool, error: str)"""
        if not slug:
            return False, "Slug is required"
        if len(slug) < Arena.MIN_SLUG_LENGTH:
            return False, f"Slug must be at least {Arena.MIN_SLUG_LENGTH} characters"
        if len(slug) > Arena.MAX_SLUG_LENGTH:
            return False, f"Slug cannot exceed {Arena.MAX_SLUG_LENGTH} characters"
        if not slug.isalnum():
            return False, "Slug must be alphanumeric (letters and numbers only)"
        return True, ""
    
    def to_dict(self) -> dict:
        return {
            "slug": self.slug,
            "creator": self.creator,
            "created_at": self.created_at,
            "total_games": self.total_games,
            "total_volume": self.total_volume,
            "creator_earnings": self.creator_earnings,
            "last_game_at": self.last_game_at,
            "description": self.description,
            "is_active": self.is_active,
            "trading_pair": f"IGP/{self.slug.upper()}"
        }


@dataclass
class GameRoom:
    room_id: str
    host: str
    players: Dict[str, Player] = field(default_factory=dict)
    phase: GamePhase = GamePhase.LOBBY
    max_players: int = 40
    entry_fee_usdx: float = 5.0
    starting_igp: float = 10000.0
    game_duration_seconds: int = 180
    
    price_history: List[dict] = field(default_factory=list)
    current_price: float = 100.0
    
    created_at: str = ""
    started_at: str = ""
    ended_at: str = ""
    game_end_time: float = 0.0
    
    total_pot: float = 0.0
    winners: List[dict] = field(default_factory=list)
    limit_orders: Dict[str, LimitOrder] = field(default_factory=dict)
    paid_players: set = field(default_factory=set)
    
    game_seed: str = ""
    game_hash: str = ""
    
    arena_slug: str = ""
    
    def get_trading_pair(self) -> str:
        """Get the trading pair display name"""
        if self.arena_slug:
            return f"IGP/{self.arena_slug.upper()}"
        return "ITC/IGP"
    
    def to_dict(self) -> dict:
        return {
            "room_id": self.room_id,
            "host": self.host,
            "players": {k: v.to_dict() for k, v in self.players.items()},
            "phase": self.phase.value,
            "max_players": self.max_players,
            "entry_fee_usdx": self.entry_fee_usdx,
            "starting_igp": self.starting_igp,
            "game_duration_seconds": self.game_duration_seconds,
            "current_price": self.current_price,
            "price_history": self.price_history[-100:],
            "created_at": self.created_at,
            "started_at": self.started_at,
            "ended_at": self.ended_at,
            "game_end_time": self.game_end_time,
            "total_pot": self.total_pot,
            "winners": self.winners,
            "player_count": len(self.players),
            "limit_orders": {k: v.to_dict() for k, v in self.limit_orders.items()},
            "paid_players": list(self.paid_players),
            "game_seed": self.game_seed,
            "game_hash": self.game_hash,
            "arena_slug": self.arena_slug,
            "trading_pair": self.get_trading_pair()
        }


class PriceSimulator:
    """
    Volatile price simulation using geometric Brownian motion
    with momentum, mean reversion, and random shocks
    """
    
    def __init__(self, initial_price: float = 100.0):
        self.price = initial_price
        self.momentum = 0.0
        self.volatility = 0.02
        self.mean_reversion_strength = 0.01
        self.mean_price = initial_price
        self.shock_probability = 0.05
    
    def next_price(self) -> float:
        random_walk = random.gauss(0, self.volatility)
        
        mean_reversion = self.mean_reversion_strength * (self.mean_price - self.price) / self.price
        
        self.momentum = 0.7 * self.momentum + 0.3 * random_walk
        
        if random.random() < self.shock_probability:
            shock = random.choice([-1, 1]) * random.uniform(0.03, 0.08)
            random_walk += shock
        
        price_change = random_walk + mean_reversion + self.momentum * 0.5
        
        self.price = self.price * (1 + price_change)
        
        self.price = max(10, min(500, self.price))
        
        return round(self.price, 2)


class TradingArenaEngine:
    """
    Main game engine managing rooms, players, and game state
    """
    
    ENTRY_FEE_USDX = 5.0
    STARTING_IGP = 10000.0
    GAME_DURATION = 180
    MAX_PLAYERS = 40
    COUNTDOWN_SECONDS = 5
    TICK_INTERVAL = 0.5
    
    PRIZE_DISTRIBUTION = [
        (1, 3000),
        (2, 1500),
        (3, 1000),
        (4, 500),
        (5, 500),
    ]
    
    def __init__(self, redis: aioredis.Redis):
        self.redis = redis
        self.balance_manager = USDxCreatorBalanceManager(redis)
        self.rooms: Dict[str, GameRoom] = {}
        self.active_games: Dict[str, asyncio.Task] = {}
        self.price_simulators: Dict[str, PriceSimulator] = {}
        self.connections: Dict[str, List[Any]] = {}
        self.bot_config: Optional[BotConfig] = None
    
    async def initialize_games(self):
        """
        Restore active game rooms from Redis on boot.
        This allows players to reconnect after server restart.
        """
        print("[iTRADE] Initializing game engine - restoring rooms from Redis...")
        
        keys = await self.redis.keys("trading_arena:room:*")
        restored_count = 0
        expired_count = 0
        
        for key in keys:
            try:
                data = await self.redis.get(key)
                if not data:
                    continue
                
                room_data = json.loads(data)
                phase = room_data.get("phase", "")
                room_id = room_data.get("room_id", "")
                
                if phase in ("lobby", "countdown", "trading"):
                    room = GameRoom(
                        room_id=room_data["room_id"],
                        host=room_data["host"],
                        phase=GamePhase(room_data["phase"]),
                        max_players=room_data["max_players"],
                        entry_fee_usdx=room_data["entry_fee_usdx"],
                        starting_igp=room_data["starting_igp"],
                        game_duration_seconds=room_data["game_duration_seconds"],
                        current_price=room_data["current_price"],
                        price_history=room_data.get("price_history", []),
                        created_at=room_data["created_at"],
                        started_at=room_data.get("started_at", ""),
                        ended_at=room_data.get("ended_at", ""),
                        total_pot=room_data.get("total_pot", 0),
                        winners=room_data.get("winners", []),
                        arena_slug=room_data.get("arena_slug", ""),
                        paid_players=set(room_data.get("paid_players", [])),
                        game_seed=room_data.get("game_seed", ""),
                        game_hash=room_data.get("game_hash", "")
                    )
                    
                    for username, player_data in room_data.get("players", {}).items():
                        room.players[username] = Player(**player_data)
                    
                    for order_id, order_data in room_data.get("limit_orders", {}).items():
                        room.limit_orders[order_id] = LimitOrder(**order_data)
                    
                    self.rooms[room_id] = room
                    
                    if phase == "trading":
                        self.price_simulators[room_id] = PriceSimulator(room.current_price)
                        task = asyncio.create_task(self._run_game_loop(room_id))
                        self.active_games[room_id] = task
                        print(f"[iTRADE] Restored active game {room_id} (trading phase)")
                    else:
                        print(f"[iTRADE] Restored room {room_id} (phase: {phase})")
                    
                    restored_count += 1
                    
            except Exception as e:
                print(f"[iTRADE] Error restoring room from {key}: {e}")
                continue
        
        print(f"[iTRADE] Initialization complete: {restored_count} active rooms restored")
    
    async def _load_bot_config(self) -> BotConfig:
        """Load bot configuration from Redis"""
        config_key = "trading_arena:bot_config"
        data = await self.redis.hgetall(config_key)
        if data:
            return BotConfig.from_dict(data)
        return BotConfig()
    
    async def save_bot_config(self, config: BotConfig):
        """Save bot configuration to Redis"""
        config_key = "trading_arena:bot_config"
        await self.redis.hset(config_key, mapping={
            "enabled": str(config.enabled).lower(),
            "min_bots_per_room": str(config.min_bots_per_room),
            "max_bots_per_room": str(config.max_bots_per_room),
            "win_rate": str(config.win_rate),
            "trade_frequency": str(config.trade_frequency)
        })
        self.bot_config = config
    
    async def get_bot_config(self) -> BotConfig:
        """Get current bot configuration"""
        if not self.bot_config:
            self.bot_config = await self._load_bot_config()
        return self.bot_config
    
    def _arena_key(self, slug: str) -> str:
        """Redis key for arena data"""
        return f"trading_arena:arena:{slug.lower()}"
    
    def _arena_history_key(self, slug: str) -> str:
        """Redis key for arena game history"""
        return f"trading_arena:arena_history:{slug.lower()}"
    
    def _global_history_key(self) -> str:
        """Redis key for global game history (all games ever played)"""
        return "trading_arena:global_history"
    
    async def get_game_history(self, page: int = 1, limit: int = 20, arena_slug: str = None) -> dict:
        """
        Get paginated game history.
        
        Args:
            page: Page number (1-indexed)
            limit: Items per page (max 100)
            arena_slug: Optional - filter by arena
        
        Returns:
            Dict with games, total_count, page, limit, total_pages
        """
        limit = min(limit, 100)
        start = (page - 1) * limit
        end = start + limit - 1
        
        if arena_slug:
            key = self._arena_history_key(arena_slug)
        else:
            key = self._global_history_key()
        
        total_count = await self.redis.llen(key)
        
        games_raw = await self.redis.lrange(key, start, end)
        games = [json.loads(g) for g in games_raw]
        
        total_pages = (total_count + limit - 1) // limit if total_count > 0 else 1
        
        return {
            "games": games,
            "total_count": total_count,
            "page": page,
            "limit": limit,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_prev": page > 1
        }
    
    async def get_user_game_history(self, username: str, page: int = 1, limit: int = 20) -> dict:
        """
        Get paginated game history for a specific user.
        Scans global history for games where user was a player.
        """
        limit = min(limit, 100)
        
        all_games = await self.redis.lrange(self._global_history_key(), 0, -1)
        
        user_games = []
        for game_raw in all_games:
            game = json.loads(game_raw)
            if any(w.get("username") == username for w in game.get("winners", [])):
                user_games.append(game)
        
        total_count = len(user_games)
        start = (page - 1) * limit
        end = start + limit
        games = user_games[start:end]
        
        total_pages = (total_count + limit - 1) // limit if total_count > 0 else 1
        
        return {
            "games": games,
            "total_count": total_count,
            "page": page,
            "limit": limit,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_prev": page > 1
        }
    
    async def create_arena(self, creator: str, slug: str, description: str = "") -> dict:
        """
        Create a permanent creator arena (premium users only)
        
        Returns success/failure with arena data or error message
        """
        valid, error = Arena.validate_slug(slug)
        if not valid:
            return {"success": False, "error": error}
        
        slug_lower = slug.lower()
        arena_key = self._arena_key(slug_lower)
        
        exists = await self.redis.exists(arena_key)
        if exists:
            return {"success": False, "error": f"Arena '{slug}' already exists"}
        
        arena = Arena(
            slug=slug_lower,
            creator=creator,
            created_at=datetime.utcnow().isoformat(),
            description=description[:200] if description else ""
        )
        
        await self.redis.hset(arena_key, mapping={
            "slug": arena.slug,
            "creator": arena.creator,
            "created_at": arena.created_at,
            "total_games": str(arena.total_games),
            "total_volume": str(arena.total_volume),
            "creator_earnings": str(arena.creator_earnings),
            "last_game_at": arena.last_game_at,
            "description": arena.description,
            "is_active": "true"
        })
        
        await self.redis.sadd("trading_arena:all_arenas", slug_lower)
        
        print(f"[iTRADE] Arena '{slug_lower}' created by {creator}")
        return {"success": True, "arena": arena.to_dict()}
    
    async def get_arena(self, slug: str) -> Optional[Arena]:
        """Get arena by slug"""
        arena_key = self._arena_key(slug.lower())
        data = await self.redis.hgetall(arena_key)
        
        if not data:
            return None
        
        return Arena(
            slug=data.get("slug", slug.lower()),
            creator=data.get("creator", ""),
            created_at=data.get("created_at", ""),
            total_games=int(data.get("total_games", 0)),
            total_volume=float(data.get("total_volume", 0)),
            creator_earnings=float(data.get("creator_earnings", 0)),
            last_game_at=data.get("last_game_at", ""),
            description=data.get("description", ""),
            is_active=data.get("is_active", "true") == "true"
        )
    
    async def get_arena_history(self, slug: str, limit: int = 50) -> list:
        """Get game history for an arena"""
        history_key = self._arena_history_key(slug.lower())
        games = await self.redis.lrange(history_key, 0, limit - 1)
        return [json.loads(g) for g in games]
    
    async def list_arenas(self, limit: int = 50) -> list:
        """List all arenas sorted by total games"""
        arena_slugs = await self.redis.smembers("trading_arena:all_arenas")
        
        arenas = []
        for slug in arena_slugs:
            arena = await self.get_arena(slug)
            if arena and arena.is_active:
                arenas.append(arena.to_dict())
        
        arenas.sort(key=lambda a: a["total_games"], reverse=True)
        return arenas[:limit]
    
    async def _save_arena_game(self, arena_slug: str, room: GameRoom, creator_fee: float):
        """Save completed game to arena history and update arena stats"""
        arena_key = self._arena_key(arena_slug)
        history_key = self._arena_history_key(arena_slug)
        
        game_summary = {
            "room_id": room.room_id,
            "player_count": len([p for p in room.players.values() if not p.is_bot]),
            "total_pot": room.total_pot,
            "creator_fee": creator_fee,
            "winners": room.winners[:3],
            "started_at": room.started_at,
            "ended_at": room.ended_at,
            "duration_seconds": room.game_duration_seconds,
            "game_hash": room.game_hash
        }
        
        await self.redis.lpush(history_key, json.dumps(game_summary))
        await self.redis.ltrim(history_key, 0, 499)
        
        await self.redis.hincrby(arena_key, "total_games", 1)
        await self.redis.hincrbyfloat(arena_key, "total_volume", room.total_pot)
        await self.redis.hincrbyfloat(arena_key, "creator_earnings", creator_fee)
        await self.redis.hset(arena_key, "last_game_at", room.ended_at)
        
        print(f"[iTRADE] Arena '{arena_slug}' game recorded: pot=${room.total_pot}, creator fee=${creator_fee:.2f}")
    
    async def create_room_in_arena(self, host: str, arena_slug: str) -> dict:
        """Create a new game room within an arena"""
        arena = await self.get_arena(arena_slug)
        if not arena:
            return {"success": False, "error": f"Arena '{arena_slug}' not found"}
        
        if not arena.is_active:
            return {"success": False, "error": "This arena is currently inactive"}
        
        success, _, _ = await self.balance_manager.deduct_bet(
            host, 
            self.ENTRY_FEE_USDX, 
            f"Trading Arena entry fee (arena: {arena_slug})",
            reference_id=arena_slug
        )
        if not success:
            return {"success": False, "error": "Insufficient USDx balance (5 USDx required)"}
        
        room_id = str(uuid.uuid4())[:8].upper()
        
        room = GameRoom(
            room_id=room_id,
            host=host,
            created_at=datetime.utcnow().isoformat(),
            arena_slug=arena_slug.lower()
        )
        
        host_player = Player(
            username=host,
            igp_balance=self.STARTING_IGP,
            joined_at=datetime.utcnow().isoformat()
        )
        room.players[host] = host_player
        room.paid_players.add(host)
        room.total_pot = self.ENTRY_FEE_USDX
        
        await self._add_bots_to_room(room)
        await self._save_room(room)
        
        print(f"[iTRADE] Room {room_id} created in arena '{arena_slug}' by {host}")
        return {"success": True, "room_id": room_id, "room": room.to_dict(), "arena": arena.to_dict()}
    
    def _generate_bot_name(self, existing_names: set) -> str:
        """Generate a unique bot username"""
        available = [name for name in BOT_NAMES if f"[ITC]{name}" not in existing_names]
        if available:
            return f"[ITC]{random.choice(available)}"
        return f"[ITC]Trader{random.randint(1000, 9999)}"
    
    async def _add_bots_to_room(self, room: GameRoom):
        """Add bot players to a room before game starts (max 10 bots so humans can join)
        
        IMPORTANT: Bots contribute 5 USDx each to the prize pool so winners get proper payouts.
        This capital is injected virtually (no real USDx deducted) but increases the pot.
        """
        config = await self.get_bot_config()
        if not config.enabled:
            return
        
        existing_bots = sum(1 for p in room.players.values() if p.is_bot)
        max_new_bots = BotConfig.MAX_BOTS_ALLOWED - existing_bots
        
        if max_new_bots <= 0:
            print(f"[iTRADE] Room {room.room_id} already has max bots ({existing_bots})")
            return
        
        existing_names = set(room.players.keys())
        num_bots = random.randint(config.min_bots_per_room, config.max_bots_per_room)
        
        available_slots = room.max_players - len(room.players)
        num_bots = min(num_bots, available_slots, max_new_bots)
        
        bots_added = 0
        for _ in range(num_bots):
            bot_name = self._generate_bot_name(existing_names)
            existing_names.add(bot_name)
            
            bot_player = Player(
                username=bot_name,
                igp_balance=self.STARTING_IGP,
                joined_at=datetime.utcnow().isoformat(),
                is_bot=True
            )
            room.players[bot_name] = bot_player
            bots_added += 1
        
        bot_pool_contribution = bots_added * self.ENTRY_FEE_USDX
        room.total_pot += bot_pool_contribution
        
        print(f"[iTRADE] Added {bots_added} bots to room {room.room_id} (+{bot_pool_contribution} USDx to pool, total: {room.total_pot} USDx)")
    
    async def _bot_trading_tick(self, room: GameRoom, price_trend: float):
        """Execute bot trades for current tick"""
        config = await self.get_bot_config()
        
        for username, player in room.players.items():
            if not player.is_bot:
                continue
            
            if random.random() > config.trade_frequency:
                continue
            
            win_bias = (config.win_rate - 0.5) * 2
            
            trend_signal = 1 if price_trend > 0 else -1
            
            if random.random() < config.win_rate:
                should_buy = trend_signal > 0
            else:
                should_buy = trend_signal < 0
            
            trade_percent = random.uniform(0.1, 0.4)
            
            if should_buy and player.igp_balance > 100:
                amount = player.igp_balance * trade_percent
                assets_bought = amount / room.current_price
                player.igp_balance -= amount
                player.asset_holdings += assets_bought
                player.last_trade_at = datetime.utcnow().isoformat()
            
            elif not should_buy and player.asset_holdings > 0:
                sell_amount = player.asset_holdings * trade_percent
                igp_received = sell_amount * room.current_price
                player.asset_holdings -= sell_amount
                player.igp_balance += igp_received
                player.last_trade_at = datetime.utcnow().isoformat()
    
    def _room_key(self, room_id: str) -> str:
        return f"trading_arena:room:{room_id}"
    
    def _player_rooms_key(self, username: str) -> str:
        return f"trading_arena:player_rooms:{username}"
    
    async def _save_room(self, room: GameRoom):
        """Persist room state to Redis"""
        key = self._room_key(room.room_id)
        await self.redis.set(key, json.dumps(room.to_dict()), ex=3600)
        self.rooms[room.room_id] = room
    
    async def _load_room(self, room_id: str) -> Optional[GameRoom]:
        """Load room from cache or Redis"""
        if room_id in self.rooms:
            return self.rooms[room_id]
        
        key = self._room_key(room_id)
        data = await self.redis.get(key)
        if not data:
            return None
        
        room_data = json.loads(data)
        room = GameRoom(
            room_id=room_data["room_id"],
            host=room_data["host"],
            phase=GamePhase(room_data["phase"]),
            max_players=room_data["max_players"],
            entry_fee_usdx=room_data["entry_fee_usdx"],
            starting_igp=room_data["starting_igp"],
            game_duration_seconds=room_data["game_duration_seconds"],
            current_price=room_data["current_price"],
            price_history=room_data.get("price_history", []),
            created_at=room_data["created_at"],
            started_at=room_data.get("started_at", ""),
            ended_at=room_data.get("ended_at", ""),
            total_pot=room_data.get("total_pot", 0),
            winners=room_data.get("winners", []),
            arena_slug=room_data.get("arena_slug", ""),
            paid_players=set(room_data.get("paid_players", [])),
            game_seed=room_data.get("game_seed", ""),
            game_hash=room_data.get("game_hash", "")
        )
        
        for username, player_data in room_data.get("players", {}).items():
            room.players[username] = Player(**player_data)
        
        for order_id, order_data in room_data.get("limit_orders", {}).items():
            room.limit_orders[order_id] = LimitOrder(**order_data)
        
        self.rooms[room_id] = room
        return room
    
    async def create_room(self, host: str) -> dict:
        """Create a new game room - host pays 5 USDx entry fee"""
        success, _, _ = await self.balance_manager.deduct_bet(
            host, 
            self.ENTRY_FEE_USDX, 
            "Trading Arena entry fee",
            reference_id=None
        )
        if not success:
            return {"success": False, "error": "Insufficient USDx balance (5 USDx required to create room)"}
        
        room_id = str(uuid.uuid4())[:8].upper()
        
        room = GameRoom(
            room_id=room_id,
            host=host,
            created_at=datetime.utcnow().isoformat()
        )
        
        host_player = Player(
            username=host,
            igp_balance=self.STARTING_IGP,
            joined_at=datetime.utcnow().isoformat()
        )
        room.players[host] = host_player
        room.paid_players.add(host)
        room.total_pot = self.ENTRY_FEE_USDX
        
        await self._add_bots_to_room(room)
        
        await self._save_room(room)
        
        return {"success": True, "room_id": room_id, "room": room.to_dict()}
    
    async def join_room(self, room_id: str, username: str) -> dict:
        """
        Join a room by paying 5 USDx entry fee
        If player already paid (left and rejoining), they get back in free
        Returns success/failure and room state
        """
        if room_id in self.rooms:
            del self.rooms[room_id]
        
        room = await self._load_room(room_id)
        if not room:
            return {"success": False, "error": "Room not found"}
        
        if room.phase != GamePhase.LOBBY:
            return {"success": False, "error": "Game already started"}
        
        if username in room.players:
            return {"success": True, "room": room.to_dict(), "player": room.players[username].to_dict(), "rejoined": True, "message": "Already in room"}
        
        if len(room.players) >= room.max_players:
            return {"success": False, "error": "Room is full"}
        
        already_paid = username in room.paid_players
        
        if not already_paid:
            success, _, _ = await self.balance_manager.deduct_bet(
                username, 
                self.ENTRY_FEE_USDX, 
                f"Trading Arena entry fee (Room: {room_id})",
                reference_id=room_id
            )
            if not success:
                return {"success": False, "error": "Insufficient USDx balance (5 USDx required)"}
            room.paid_players.add(username)
            room.total_pot += self.ENTRY_FEE_USDX
        
        player = Player(
            username=username,
            igp_balance=self.STARTING_IGP,
            joined_at=datetime.utcnow().isoformat()
        )
        room.players[username] = player
        
        await self._save_room(room)
        await self._broadcast_room_update(room)
        
        rejoined_msg = " (rejoined - no charge)" if already_paid else ""
        return {"success": True, "room": room.to_dict(), "player": player.to_dict(), "rejoined": already_paid}
    
    async def leave_room(self, room_id: str, username: str) -> dict:
        """Leave a room (only in lobby phase, entry fee is forfeited)
        If host leaves, game auto-starts with remaining players"""
        if room_id in self.rooms:
            del self.rooms[room_id]
        
        room = await self._load_room(room_id)
        if not room:
            return {"success": False, "error": "Room not found"}
        
        if username not in room.players:
            return {"success": False, "error": "Not in this room"}
        
        if room.phase != GamePhase.LOBBY:
            return {"success": False, "error": "Cannot leave after game started"}
        
        was_host = room.host == username
        del room.players[username]
        
        if not room.players:
            await self.redis.delete(self._room_key(room_id))
            if room_id in self.rooms:
                del self.rooms[room_id]
            return {"success": True, "room_deleted": True}
        
        if was_host:
            real_player_names = [name for name, p in room.players.items() if not p.is_bot]
            if real_player_names:
                room.host = real_player_names[0]
            else:
                room.host = list(room.players.keys())[0]
            
            await self._add_bots_to_room(room)
            
            room.phase = GamePhase.COUNTDOWN
            room.started_at = datetime.utcnow().isoformat()
            
            room.game_seed, room.game_hash = generate_game_proof(
                room.room_id, room.started_at, len(room.players)
            )
            
            self.price_simulators[room_id] = PriceSimulator(100.0)
            room.current_price = 100.0
            room.price_history = [{
                "time": 0,
                "price": 100.0,
                "timestamp": datetime.utcnow().isoformat()
            }]
            
            await self._save_room(room)
            if room_id in self.rooms:
                del self.rooms[room_id]
            await self._broadcast_room_update(room)
            
            game_task = asyncio.create_task(self._run_game_loop(room_id))
            self.active_games[room_id] = game_task
            
            bot_count = len([p for p in room.players.values() if p.is_bot])
            print(f"[iTRADE] Host {username} left room {room_id} - game AUTO-STARTED with {len(real_player_names)} players + {bot_count} bots (proof: {room.game_hash[:16]}...)")
            return {"success": True, "game_auto_started": True}
        
        await self._save_room(room)
        if room_id in self.rooms:
            del self.rooms[room_id]
        await self._broadcast_room_update(room)
        
        return {"success": True}
    
    async def start_game(self, room_id: str, username: str) -> dict:
        """Start the game (host only, minimum 1 real player - bots will fill)"""
        room = await self._load_room(room_id)
        if not room:
            return {"success": False, "error": "Room not found"}
        
        if room.host != username:
            return {"success": False, "error": "Only the host can start the game"}
        
        if room.phase != GamePhase.LOBBY:
            return {"success": False, "error": "Game already started"}
        
        real_players = [p for p in room.players.values() if not p.is_bot]
        if len(real_players) < 1:
            return {"success": False, "error": "Need at least 1 player to start"}
        
        room.phase = GamePhase.COUNTDOWN
        room.started_at = datetime.utcnow().isoformat()
        
        room.game_seed, room.game_hash = generate_game_proof(
            room.room_id, room.started_at, len(room.players)
        )
        
        self.price_simulators[room_id] = PriceSimulator(100.0)
        room.current_price = 100.0
        room.price_history = [{
            "time": 0,
            "price": 100.0,
            "timestamp": datetime.utcnow().isoformat()
        }]
        
        await self._save_room(room)
        await self._broadcast_room_update(room)
        
        game_task = asyncio.create_task(self._run_game_loop(room_id))
        self.active_games[room_id] = game_task
        
        print(f"[iTRADE] Game {room_id} started with proof hash: {room.game_hash[:16]}...")
        return {"success": True, "room": room.to_dict()}
    
    async def execute_trade(self, room_id: str, username: str, action: str, amount: float,
                           order_type: str = "market", limit_price: Optional[float] = None) -> dict:
        """
        Execute a buy or sell trade during trading phase
        action: "buy" or "sell"
        amount: IGP amount for buy, or asset amount for sell
        order_type: "market" or "limit"
        limit_price: Required for limit orders
        """
        room = await self._load_room(room_id)
        if not room:
            return {"success": False, "error": "Room not found"}
        
        if room.phase != GamePhase.TRADING:
            return {"success": False, "error": "Trading not active"}
        
        if username not in room.players:
            return {"success": False, "error": "Not in this room"}
        
        player = room.players[username]
        current_price = room.current_price
        
        if order_type == "limit":
            if limit_price is None or limit_price <= 0:
                return {"success": False, "error": "Limit price required"}
            
            EPSILON = 1e-8
            if action == "buy" and amount > player.igp_balance + EPSILON:
                return {"success": False, "error": "Insufficient IGP for limit order"}
            if action == "sell" and amount > player.asset_holdings + EPSILON:
                return {"success": False, "error": "Insufficient assets for limit order"}
            
            order_id = str(uuid.uuid4())[:8]
            limit_order = LimitOrder(
                id=order_id,
                player=username,
                action=action,
                amount=amount,
                limit_price=limit_price,
                created_at=datetime.utcnow().isoformat()
            )
            
            if action == "buy":
                player.igp_balance -= amount
            else:
                player.asset_holdings -= amount
            
            room.limit_orders[order_id] = limit_order
            await self._save_room(room)
            
            return {
                "success": True,
                "order_type": "limit",
                "order": limit_order.to_dict(),
                "player": player.to_dict(),
                "message": f"Limit {action} order placed at ${limit_price:.2f}"
            }
        
        if action == "buy":
            EPSILON = 1e-8
            if amount <= 0 or amount > player.igp_balance + EPSILON:
                return {"success": False, "error": "Invalid buy amount"}
            
            assets_bought = amount / current_price
            player.igp_balance -= amount
            player.asset_holdings += assets_bought
            player.total_cost_basis += amount
            player.total_trades += 1
            player.total_buys += 1
            
            # Record trade in history with chart position
            player.trade_history.append({
                "action": "buy",
                "price": current_price,
                "amount": assets_bought,
                "tick": len(room.price_history)
            })
            
            trade = Trade(
                player=username,
                action="buy",
                amount=assets_bought,
                price=current_price,
                timestamp=datetime.utcnow().isoformat(),
                igp_spent=amount,
                order_type="market"
            )
            
        elif action == "sell":
            EPSILON = 1e-8
            if amount <= 0 or amount > player.asset_holdings + EPSILON:
                return {"success": False, "error": "Invalid sell amount"}
            
            igp_received = amount * current_price
            sell_ratio = amount / player.asset_holdings if player.asset_holdings > 0 else 1
            cost_basis_sold = player.total_cost_basis * sell_ratio
            player.total_cost_basis -= cost_basis_sold
            player.asset_holdings -= amount
            player.igp_balance += igp_received
            player.total_trades += 1
            player.total_sells += 1
            
            # Record trade in history with chart position
            player.trade_history.append({
                "action": "sell",
                "price": current_price,
                "amount": amount,
                "tick": len(room.price_history)
            })
            
            trade = Trade(
                player=username,
                action="sell",
                amount=amount,
                price=current_price,
                timestamp=datetime.utcnow().isoformat(),
                igp_received=igp_received,
                order_type="market"
            )
        else:
            return {"success": False, "error": "Invalid action"}
        
        player.last_trade_at = datetime.utcnow().isoformat()
        
        await self._save_room(room)
        await self._broadcast_trade(room, trade)
        
        return {
            "success": True,
            "trade": asdict(trade),
            "player": player.to_dict(),
            "portfolio_value": player.portfolio_value(current_price)
        }
    
    async def _process_limit_orders(self, room: 'GameRoom') -> List[Trade]:
        """Process limit orders when price changes - returns executed trades"""
        executed_trades = []
        orders_to_remove = []
        
        for order_id, order in room.limit_orders.items():
            if order.status != "open":
                continue
            
            player = room.players.get(order.player)
            if not player:
                orders_to_remove.append(order_id)
                continue
            
            current_price = room.current_price
            should_execute = False
            
            if order.action == "buy" and current_price <= order.limit_price:
                should_execute = True
            elif order.action == "sell" and current_price >= order.limit_price:
                should_execute = True
            
            if should_execute:
                if order.action == "buy":
                    assets_bought = order.amount / current_price
                    player.asset_holdings += assets_bought
                    player.total_cost_basis += order.amount
                    player.total_trades += 1
                    player.total_buys += 1
                    
                    trade = Trade(
                        player=order.player,
                        action="buy",
                        amount=assets_bought,
                        price=current_price,
                        timestamp=datetime.utcnow().isoformat(),
                        igp_spent=order.amount,
                        order_type="limit"
                    )
                else:
                    igp_received = order.amount * current_price
                    player.igp_balance += igp_received
                    player.total_trades += 1
                    player.total_sells += 1
                    
                    trade = Trade(
                        player=order.player,
                        action="sell",
                        amount=order.amount,
                        price=current_price,
                        timestamp=datetime.utcnow().isoformat(),
                        igp_received=igp_received,
                        order_type="limit"
                    )
                
                player.last_trade_at = datetime.utcnow().isoformat()
                order.status = "filled"
                order.filled_amount = order.amount
                executed_trades.append(trade)
                orders_to_remove.append(order_id)
        
        for order_id in orders_to_remove:
            if order_id in room.limit_orders:
                del room.limit_orders[order_id]
        
        return executed_trades
    
    async def cancel_limit_order(self, room_id: str, username: str, order_id: str) -> dict:
        """Cancel a pending limit order and return reserved funds"""
        room = await self._load_room(room_id)
        if not room:
            return {"success": False, "error": "Room not found"}
        
        if order_id not in room.limit_orders:
            return {"success": False, "error": "Order not found"}
        
        order = room.limit_orders[order_id]
        if order.player != username:
            return {"success": False, "error": "Not your order"}
        
        if order.status != "open":
            return {"success": False, "error": "Order already executed or cancelled"}
        
        player = room.players.get(username)
        if not player:
            return {"success": False, "error": "Player not found"}
        
        if order.action == "buy":
            player.igp_balance += order.amount
        else:
            player.asset_holdings += order.amount
        
        order.status = "cancelled"
        del room.limit_orders[order_id]
        
        await self._save_room(room)
        
        return {
            "success": True,
            "message": "Order cancelled",
            "player": player.to_dict()
        }
    
    async def get_player_orders(self, room_id: str, username: str) -> List[dict]:
        """Get all limit orders for a player"""
        room = await self._load_room(room_id)
        if not room:
            return []
        
        return [
            order.to_dict() for order in room.limit_orders.values()
            if order.player == username
        ]
    
    async def get_room_state(self, room_id: str) -> Optional[dict]:
        """Get current room state including leaderboard"""
        room = await self._load_room(room_id)
        if not room:
            return None
        
        leaderboard = self._calculate_leaderboard(room)
        
        state = room.to_dict()
        state["leaderboard"] = leaderboard
        
        return state
    
    async def get_leaderboard(self, room_id: str) -> Optional[list]:
        """Get leaderboard for a room"""
        room = await self._load_room(room_id)
        if not room:
            return None
        return self._calculate_leaderboard(room)
    
    async def get_player_state(self, room_id: str, username: str) -> Optional[dict]:
        """Get player's current state in a room with comprehensive stats"""
        room = await self._load_room(room_id)
        if not room or username not in room.players:
            return None
        
        player = room.players[username]
        portfolio_value = player.portfolio_value(room.current_price)
        starting_value = room.starting_igp
        
        return {
            "player": player.to_dict(),
            "portfolio_value": round(portfolio_value, 2),
            "current_price": room.current_price,
            "avg_buy_price": round(player.avg_buy_price(), 4),
            "unrealized_pnl": round(player.unrealized_pnl(room.current_price), 2),
            "unrealized_pnl_percent": round(player.unrealized_pnl_percent(room.current_price), 2),
            "total_pnl": round(portfolio_value - starting_value, 2),
            "total_pnl_percent": round((portfolio_value / starting_value - 1) * 100, 2),
            "total_trades": player.total_trades,
            "total_buys": player.total_buys,
            "total_sells": player.total_sells
        }
    
    async def list_open_rooms(self) -> List[dict]:
        """List all rooms in lobby phase"""
        open_rooms = []
        
        keys = await self.redis.keys("trading_arena:room:*")
        for key in keys:
            data = await self.redis.get(key)
            if data:
                room_data = json.loads(data)
                if room_data.get("phase") == "lobby":
                    open_rooms.append({
                        "room_id": room_data["room_id"],
                        "host": room_data["host"],
                        "player_count": len(room_data.get("players", {})),
                        "max_players": room_data.get("max_players", 40),
                        "entry_fee": room_data.get("entry_fee_usdx", 5.0),
                        "created_at": room_data.get("created_at", "")
                    })
        
        return sorted(open_rooms, key=lambda x: x.get("created_at", ""), reverse=True)
    
    async def list_live_games(self) -> List[dict]:
        """List all games currently in countdown, trading, or finished phase for spectators"""
        live_games = []
        
        keys = await self.redis.keys("trading_arena:room:*")
        for key in keys:
            data = await self.redis.get(key)
            if data:
                room_data = json.loads(data)
                phase = room_data.get("phase")
                if phase in ("countdown", "trading", "finished"):
                    players = room_data.get("players", {})
                    leaderboard = []
                    current_price = room_data.get("current_price", 100)
                    
                    for username, player in players.items():
                        igp = player.get("igp_balance", 10000)
                        assets = player.get("asset_holdings", 0)
                        portfolio = igp + (assets * current_price)
                        leaderboard.append({
                            "username": username,
                            "portfolio_value": round(portfolio, 2),
                            "pnl_percent": round((portfolio / 10000 - 1) * 100, 2),
                            "is_bot": player.get("is_bot", False)
                        })
                    
                    leaderboard.sort(key=lambda x: x["portfolio_value"], reverse=True)
                    
                    price_history = room_data.get("price_history", [])
                    recent_prices = price_history[-20:] if len(price_history) > 20 else price_history
                    
                    import time
                    from datetime import datetime
                    remaining = 0
                    started_at = room_data.get("started_at", "")
                    if started_at and phase == "trading":
                        try:
                            started_ts = datetime.fromisoformat(started_at).timestamp()
                            game_end = started_ts + room_data.get("game_duration_seconds", 120)
                            remaining = max(0, int(game_end - time.time()))
                        except:
                            remaining = 0
                    
                    live_games.append({
                        "room_id": room_data["room_id"],
                        "phase": phase,
                        "player_count": len(players),
                        "current_price": current_price,
                        "price_change": round(current_price - 100, 2),
                        "price_change_percent": round((current_price / 100 - 1) * 100, 2),
                        "recent_prices": [p.get("price", 100) for p in recent_prices],
                        "top_players": leaderboard[:3],
                        "time_remaining": remaining,
                        "total_pot": room_data.get("total_pot", 0)
                    })
        
        return sorted(live_games, key=lambda x: x.get("player_count", 0), reverse=True)
    
    async def get_spectator_state(self, room_id: str) -> Optional[dict]:
        """Get spectator-friendly state of a live game"""
        room = await self._load_room(room_id)
        if not room or room.phase not in (GamePhase.COUNTDOWN, GamePhase.TRADING, GamePhase.FINISHED):
            return None
        
        leaderboard = self._calculate_leaderboard(room)
        
        import time
        from datetime import datetime
        remaining = 0
        if room.started_at and room.phase == GamePhase.TRADING:
            try:
                started_ts = datetime.fromisoformat(room.started_at).timestamp()
                game_end = started_ts + room.game_duration_seconds
                remaining = max(0, int(game_end - time.time()))
            except:
                remaining = 0
        
        return {
            "room_id": room.room_id,
            "phase": room.phase.value,
            "player_count": len(room.players),
            "current_price": room.current_price,
            "price_history": room.price_history[-100:],
            "leaderboard": leaderboard,
            "time_remaining": remaining,
            "total_pot": room.total_pot
        }
    
    def _calculate_leaderboard(self, room: GameRoom) -> List[dict]:
        """Calculate current leaderboard based on portfolio values"""
        leaderboard = []
        
        for username, player in room.players.items():
            portfolio_value = player.portfolio_value(room.current_price)
            leaderboard.append({
                "username": username,
                "igp_balance": round(player.igp_balance, 2),
                "asset_holdings": round(player.asset_holdings, 4),
                "portfolio_value": round(portfolio_value, 2),
                "pnl": round(portfolio_value - room.starting_igp, 2),
                "pnl_percent": round((portfolio_value / room.starting_igp - 1) * 100, 2),
                "is_bot": player.is_bot
            })
        
        leaderboard.sort(key=lambda x: x["portfolio_value"], reverse=True)
        
        for i, entry in enumerate(leaderboard):
            entry["rank"] = i + 1
        
        return leaderboard
    
    async def _run_game_loop(self, room_id: str):
        """Main game loop - runs countdown then trading phase"""
        try:
            room = await self._load_room(room_id)
            if not room:
                return
            
            for i in range(self.COUNTDOWN_SECONDS, 0, -1):
                await self._broadcast_countdown(room, i)
                await asyncio.sleep(1)
            
            room.phase = GamePhase.TRADING
            room.game_end_time = time.time() + self.GAME_DURATION
            await self._save_room(room)
            await self._broadcast_room_update(room)
            
            simulator = self.price_simulators.get(room_id, PriceSimulator())
            ticks = int(self.GAME_DURATION / self.TICK_INTERVAL)
            
            last_price = room.current_price
            
            for tick in range(ticks):
                new_price = simulator.next_price()
                price_trend = new_price - last_price
                last_price = new_price
                room.current_price = new_price
                
                elapsed = (tick + 1) * self.TICK_INTERVAL
                room.price_history.append({
                    "time": elapsed,
                    "price": new_price,
                    "timestamp": datetime.utcnow().isoformat()
                })
                
                executed_limit_orders = await self._process_limit_orders(room)
                for trade in executed_limit_orders:
                    await self._broadcast_trade(room, trade)
                
                await self._bot_trading_tick(room, price_trend)
                
                await self._save_room(room)
                await self._broadcast_price_update(room, elapsed)
                
                await asyncio.sleep(self.TICK_INTERVAL)
            
            await self._end_game(room_id)
            
        except asyncio.CancelledError:
            pass
        except Exception as e:
            print(f"[TradingArena] Game loop error: {e}")
    
    async def _end_game(self, room_id: str):
        """End the game and distribute prizes"""
        room = await self._load_room(room_id)
        if not room:
            return
        
        room.phase = GamePhase.FINISHED
        room.ended_at = datetime.utcnow().isoformat()
        
        for username, player in room.players.items():
            if player.asset_holdings > 0:
                igp_value = player.asset_holdings * room.current_price
                player.igp_balance += igp_value
                player.asset_holdings = 0
        
        leaderboard = self._calculate_leaderboard(room)
        
        total_pot = room.total_pot
        winners = []
        
        creator_fee = 0.0
        if room.arena_slug:
            arena = await self.get_arena(room.arena_slug)
            if arena:
                creator_fee = total_pot * (Arena.CREATOR_FEE_PERCENT / 100)
                success, _, _ = await self.balance_manager.add_winnings(
                    arena.creator,
                    creator_fee,
                    f"Arena creator fee (Arena: {room.arena_slug}, Game: {room_id})",
                    reference_id=room_id
                )
                await self._save_arena_game(room.arena_slug, room, creator_fee)
                print(f"[iTRADE] Creator '{arena.creator}' earned ${creator_fee:.2f} from arena '{room.arena_slug}'")
        
        for rank, prize_bps in self.PRIZE_DISTRIBUTION:
            if rank <= len(leaderboard):
                winner = leaderboard[rank - 1]
                prize_usdx = (prize_bps / 10000) * total_pot
                
                is_bot = winner.get("is_bot", False)
                if not is_bot:
                    success, _, _ = await self.balance_manager.add_winnings(
                        winner["username"],
                        prize_usdx,
                        f"Trading Arena prize (Rank #{rank}, Game: {room_id})",
                        reference_id=room_id
                    )
                
                winners.append({
                    "rank": rank,
                    "username": winner["username"],
                    "portfolio_value": winner["portfolio_value"],
                    "pnl_percent": winner["pnl_percent"],
                    "prize_usdx": round(prize_usdx, 2) if not is_bot else 0,
                    "is_bot": is_bot
                })
        
        room.winners = winners
        await self._save_room(room)
        await self._broadcast_game_end(room, leaderboard, winners)
        
        # Save game to history
        await self._save_game_history(room, winners, creator_fee)
        
        if room_id in self.active_games:
            del self.active_games[room_id]
        if room_id in self.price_simulators:
            del self.price_simulators[room_id]
    
    async def _save_game_history(self, room: GameRoom, winners: list, creator_fee: float):
        """Save completed game to permanent history (never deleted)"""
        prizes_distributed = sum(w.get("prize_usdx", 0) for w in winners if not w.get("is_bot"))
        treasury_amount = room.total_pot - prizes_distributed - creator_fee
        
        game_record = {
            "room_id": room.room_id,
            "arena_slug": room.arena_slug or "",
            "trading_pair": room.get_trading_pair(),
            "host": room.host,
            "total_pot": room.total_pot,
            "player_count": len([p for p in room.players.values() if not p.is_bot]),
            "bot_count": len([p for p in room.players.values() if p.is_bot]),
            "prizes_distributed": prizes_distributed,
            "creator_fee": creator_fee,
            "treasury_amount": treasury_amount,
            "winners": winners,
            "players": [p.username for p in room.players.values() if not p.is_bot],
            "started_at": room.started_at,
            "ended_at": room.ended_at,
            "game_duration_seconds": room.game_duration_seconds,
            "final_price": room.current_price,
            "game_hash": room.game_hash
        }
        
        record_json = json.dumps(game_record)
        
        await self.redis.lpush(self._global_history_key(), record_json)
        
        if room.arena_slug:
            await self.redis.lpush(self._arena_history_key(room.arena_slug), record_json)
        
        print(f"[iTRADE] Game {room.room_id} saved to permanent history")
    
    def add_connection(self, room_id: str, websocket):
        """Add a WebSocket connection to a room"""
        if room_id not in self.connections:
            self.connections[room_id] = []
        self.connections[room_id].append(websocket)
    
    def remove_connection(self, room_id: str, websocket):
        """Remove a WebSocket connection from a room"""
        if room_id in self.connections:
            if websocket in self.connections[room_id]:
                self.connections[room_id].remove(websocket)
    
    async def _broadcast_room_update(self, room: GameRoom):
        """Broadcast room state update to all connected clients"""
        await self._broadcast(room.room_id, {
            "type": "room_update",
            "data": room.to_dict()
        })
    
    async def _broadcast_countdown(self, room: GameRoom, seconds: int):
        """Broadcast countdown to all connected clients"""
        await self._broadcast(room.room_id, {
            "type": "countdown",
            "data": {"seconds": seconds}
        })
    
    async def _broadcast_price_update(self, room: GameRoom, elapsed: float):
        """Broadcast price update with leaderboard"""
        leaderboard = self._calculate_leaderboard(room)
        await self._broadcast(room.room_id, {
            "type": "price_update",
            "data": {
                "price": room.current_price,
                "elapsed": elapsed,
                "remaining": room.game_duration_seconds - elapsed,
                "leaderboard": leaderboard,
                "price_history": room.price_history[-50:]
            }
        })
    
    async def _broadcast_trade(self, room: GameRoom, trade: Trade):
        """Broadcast trade notification"""
        await self._broadcast(room.room_id, {
            "type": "trade",
            "data": asdict(trade)
        })
    
    async def _broadcast_game_end(self, room: GameRoom, leaderboard: List[dict], winners: List[dict]):
        """Broadcast game end with results"""
        await self._broadcast(room.room_id, {
            "type": "game_end",
            "data": {
                "leaderboard": leaderboard,
                "winners": winners,
                "total_pot": room.total_pot,
                "final_price": room.current_price
            }
        })
    
    async def _broadcast(self, room_id: str, message: dict):
        """Broadcast message to all connections in a room"""
        if room_id not in self.connections:
            return
        
        disconnected = []
        for ws in self.connections[room_id]:
            try:
                await ws.send_json(message)
            except Exception:
                disconnected.append(ws)
        
        for ws in disconnected:
            self.connections[room_id].remove(ws)
    
    # ==================== ADMIN ANALYTICS ====================
    
    async def get_platform_stats(self) -> dict:
        """Get platform-wide statistics for admin dashboard"""
        stats = {
            "total_games": 0,
            "total_volume": 0.0,
            "total_prize_pool": 0.0,
            "treasury_revenue": 0.0,
            "creator_fees_paid": 0.0,
            "unique_players": set(),
            "active_rooms": len(self.rooms),
            "active_arenas": 0,
            "games_today": 0,
            "volume_today": 0.0,
            "live_players": 0
        }
        
        today = datetime.utcnow().date().isoformat()
        
        # Count live players in active rooms
        for room in self.rooms.values():
            real_players = [p for p in room.players.values() if not p.is_bot]
            stats["live_players"] += len(real_players)
        
        # Get all game history from global history
        games = await self.redis.lrange("itrade:history:global", 0, -1)
        for game_json in games:
            try:
                game = json.loads(game_json)
                stats["total_games"] += 1
                stats["total_volume"] += game.get("total_pot", 0)
                stats["total_prize_pool"] += game.get("prizes_distributed", 0)
                stats["treasury_revenue"] += game.get("treasury_amount", 0)
                stats["creator_fees_paid"] += game.get("creator_fee", 0)
                
                for player in game.get("players", []):
                    stats["unique_players"].add(player)
                
                ended_at = game.get("ended_at", "")
                if ended_at.startswith(today):
                    stats["games_today"] += 1
                    stats["volume_today"] += game.get("total_pot", 0)
            except:
                pass
        
        # Get arena stats as fallback/supplement
        arena_keys = await self.redis.keys("itrade:arena:*")
        stats["active_arenas"] = len(arena_keys)
        
        # If no history yet, pull stats from arenas
        if stats["total_games"] == 0:
            for key in arena_keys:
                arena_data = await self.redis.hgetall(key)
                if arena_data:
                    stats["total_games"] += int(arena_data.get("total_games", 0))
                    stats["total_volume"] += float(arena_data.get("total_volume", 0))
                    stats["creator_fees_paid"] += float(arena_data.get("creator_earnings", 0))
            # Estimate treasury and prizes from volume
            if stats["total_volume"] > 0:
                stats["treasury_revenue"] = stats["total_volume"] * 0.35
                stats["total_prize_pool"] = stats["total_volume"] * 0.60
        
        stats["unique_players"] = len(stats["unique_players"]) if isinstance(stats["unique_players"], set) else stats["unique_players"]
        
        return stats
    
    async def get_all_games_history(self, limit: int = 100, offset: int = 0) -> list:
        """Get all games history for admin review"""
        all_games = []
        
        # Get global history
        games = await self.redis.lrange("itrade:history:global", 0, -1)
        for game_json in games:
            try:
                game = json.loads(game_json)
                all_games.append(game)
            except:
                pass
        
        # Sort by ended_at descending
        all_games.sort(key=lambda x: x.get("ended_at", ""), reverse=True)
        
        return all_games[offset:offset + limit]
    
    async def get_all_arenas_admin(self) -> list:
        """Get all arenas with full stats for admin"""
        arenas = []
        arena_keys = await self.redis.keys("itrade:arena:*")
        
        for key in arena_keys:
            arena_data = await self.redis.hgetall(key)
            if arena_data:
                arena = Arena(
                    slug=arena_data.get("slug", ""),
                    creator=arena_data.get("creator", ""),
                    created_at=arena_data.get("created_at", ""),
                    total_games=int(arena_data.get("total_games", 0)),
                    total_volume=float(arena_data.get("total_volume", 0)),
                    creator_earnings=float(arena_data.get("creator_earnings", 0)),
                    last_game_at=arena_data.get("last_game_at", ""),
                    description=arena_data.get("description", ""),
                    is_active=arena_data.get("is_active", "true") == "true"
                )
                arenas.append(arena.to_dict())
        
        # Sort by total volume descending
        arenas.sort(key=lambda x: x.get("total_volume", 0), reverse=True)
        return arenas
    
    async def toggle_arena_status(self, slug: str, is_active: bool) -> dict:
        """Enable or disable an arena (admin only)"""
        arena_key = f"itrade:arena:{slug.lower()}"
        exists = await self.redis.exists(arena_key)
        
        if not exists:
            return {"success": False, "error": "Arena not found"}
        
        await self.redis.hset(arena_key, "is_active", "true" if is_active else "false")
        return {"success": True, "slug": slug, "is_active": is_active}
    
    async def get_platform_settings(self) -> dict:
        """Get platform settings (house edge, fees, etc)"""
        settings_key = "itrade:settings"
        settings = await self.redis.hgetall(settings_key)
        
        return {
            "entry_fee": float(settings.get("entry_fee", 5.0)),
            "creator_fee_percent": float(settings.get("creator_fee_percent", Arena.CREATOR_FEE_PERCENT)),
            "treasury_percent": float(settings.get("treasury_percent", 35.0)),
            "max_players": int(settings.get("max_players", 40)),
            "max_bots": int(settings.get("max_bots", 10)),
            "game_duration": int(settings.get("game_duration", 120)),
            "prize_distribution": settings.get("prize_distribution", "30,15,10,5,5")
        }
    
    async def update_platform_settings(self, settings: dict) -> dict:
        """Update platform settings (admin only)"""
        settings_key = "itrade:settings"
        
        allowed_keys = ["entry_fee", "creator_fee_percent", "treasury_percent", 
                        "max_players", "max_bots", "game_duration", "prize_distribution"]
        
        updates = {}
        for key in allowed_keys:
            if key in settings:
                updates[key] = str(settings[key])
        
        if updates:
            await self.redis.hset(settings_key, mapping=updates)
        
        return {"success": True, "updated": list(updates.keys())}
    
    async def get_player_stats(self, username: str) -> dict:
        """Get detailed stats for a specific player"""
        stats = {
            "username": username,
            "total_games": 0,
            "total_wins": 0,
            "total_wagered": 0.0,
            "total_won": 0.0,
            "net_profit": 0.0,
            "best_rank": None,
            "games": []
        }
        
        # Search through history
        games = await self.redis.lrange("itrade:history:global", 0, -1)
        for game_json in games:
            try:
                game = json.loads(game_json)
                if username in game.get("players", []):
                    stats["total_games"] += 1
                    stats["total_wagered"] += 5.0  # Entry fee
                    
                    for winner in game.get("winners", []):
                        if winner.get("username") == username:
                            stats["total_wins"] += 1
                            stats["total_won"] += winner.get("prize", 0)
                            rank = winner.get("rank", 0)
                            if stats["best_rank"] is None or rank < stats["best_rank"]:
                                stats["best_rank"] = rank
                    
                    stats["games"].append({
                        "room_id": game.get("room_id"),
                        "ended_at": game.get("ended_at"),
                        "arena_slug": game.get("arena_slug")
                    })
            except:
                pass
        
        stats["net_profit"] = stats["total_won"] - stats["total_wagered"]
        stats["games"] = stats["games"][:20]  # Last 20 games
        
        return stats
