import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 10;

app.use(express.static('.'));

const lobbies = new Map();

const GAME_MODES = {
  NORMAL: 'normal',
  ONEBLOCK: 'oneblock',
  SKYBLOCK: 'skyblock',
  FLAT: 'flat'
};

class Lobby {
  constructor(id) {
    this.id = id;
    this.players = new Map();
    this.seed = '';
    this.size = 32;
    this.gameMode = GAME_MODES.NORMAL;
    this.started = false;
    this.host = null;
  }

  addPlayer(ws, name, skin) {
    if (this.players.size >= MAX_PLAYERS) return false;
    
    const playerId = generateId();
    const player = {
      id: playerId,
      name: name,
      skin: skin || 0,
      ws: ws,
      ready: false,
      x: 0, y: 0, z: 0,
      yaw: 0, pitch: 0,
      health: 10,
      hunger: 10,
      inventory: {}
    };
    
    this.players.set(playerId, player);
    if (!this.host) this.host = playerId;
    return playerId;
  }

  removePlayer(playerId) {
    this.players.delete(playerId);
    if (this.host === playerId && this.players.size > 0) {
      this.host = this.players.keys().next().value;
      this.broadcast({
        type: 'new_host',
        hostId: this.host
      });
    }
  }

  broadcast(data, exclude = null) {
    const msg = JSON.stringify(data);
    this.players.forEach((player, id) => {
      if (id !== exclude && player.ws.readyState === 1) {
        player.ws.send(msg);
      }
    });
  }

  allReady() {
    if (this.players.size === 0) return false;
    for (const player of this.players.values()) {
      if (!player.ready) return false;
    }
    return true;
  }

  getPlayerList() {
    const list = [];
    this.players.forEach((p, id) => {
      list.push({
        id: id,
        name: p.name,
        skin: p.skin,
        ready: p.ready,
        isHost: id === this.host
      });
    });
    return list;
  }
}

function generateId() {
  return Math.random().toString(36).substr(2, 9) + Date.now().toString(36);
}

wss.on('connection', (ws) => {
  console.log('✅ Client connected');
  
  let currentLobby = null;
  let playerId = null;

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      
      switch(msg.type) {
        case 'create_lobby':
          const lobbyId = generateId().substr(0, 6).toUpperCase();
          const lobby = new Lobby(lobbyId);
          lobbies.set(lobbyId, lobby);
          playerId = lobby.addPlayer(ws, msg.name || 'Player', msg.skin || 0);
          currentLobby = lobby;
          
          ws.send(JSON.stringify({
            type: 'lobby_created',
            lobbyId: lobbyId,
            playerId: playerId,
            isHost: true,
            players: lobby.getPlayerList()
          }));
          break;

        case 'join_lobby':
          const targetLobby = lobbies.get(msg.lobbyId.toUpperCase());
          if (!targetLobby) {
            ws.send(JSON.stringify({ type: 'error', message: 'Lobby nicht gefunden' }));
            return;
          }
          
          if (targetLobby.started) {
            ws.send(JSON.stringify({ type: 'error', message: 'Spiel bereits gestartet' }));
            return;
          }
          
          if (targetLobby.players.size >= MAX_PLAYERS) {
            ws.send(JSON.stringify({ type: 'error', message: 'Lobby voll (10/10)' }));
            return;
          }
          
          playerId = targetLobby.addPlayer(ws, msg.name || 'Player', msg.skin || 0);
          currentLobby = targetLobby;
          
          ws.send(JSON.stringify({
            type: 'lobby_joined',
            lobbyId: msg.lobbyId.toUpperCase(),
            playerId: playerId,
            isHost: false,
            players: targetLobby.getPlayerList()
          }));
          
          currentLobby.broadcast({
            type: 'player_joined',
            players: currentLobby.getPlayerList()
          });
          break;

        case 'change_skin':
          if (currentLobby) {
            const player = currentLobby.players.get(playerId);
            if (player) {
              player.skin = msg.skin;
              currentLobby.broadcast({
                type: 'player_updated',
                players: currentLobby.getPlayerList()
              });
            }
          }
          break;

        case 'player_ready':
          if (currentLobby) {
            const player = currentLobby.players.get(playerId);
            if (player) {
              player.ready = msg.ready;
              
              currentLobby.broadcast({
                type: 'player_ready_update',
                players: currentLobby.getPlayerList(),
                allReady: currentLobby.allReady()
              });
            }
          }
          break;

        case 'change_gamemode':
          if (currentLobby && currentLobby.host === playerId) {
            currentLobby.gameMode = msg.gameMode;
            currentLobby.broadcast({
              type: 'gamemode_changed',
              gameMode: msg.gameMode
            });
          }
          break;

        case 'start_game':
          if (currentLobby && currentLobby.host === playerId && currentLobby.allReady()) {
            currentLobby.started = true;
            currentLobby.seed = msg.seed || String(Date.now());
            currentLobby.size = msg.size || 32;
            
            const spawnPositions = generateSpawnPositions(currentLobby.players.size, currentLobby.gameMode);
            let idx = 0;
            
            const playerData = [];
            currentLobby.players.forEach((p, id) => {
              p.x = spawnPositions[idx].x;
              p.y = spawnPositions[idx].y;
              p.z = spawnPositions[idx].z;
              playerData.push({
                id: id,
                name: p.name,
                skin: p.skin,
                x: p.x, y: p.y, z: p.z
              });
              idx++;
            });
            
            currentLobby.broadcast({
              type: 'game_start',
              seed: currentLobby.seed,
              size: currentLobby.size,
              gameMode: currentLobby.gameMode,
              players: playerData
            });
          }
          break;

        case 'player_move':
          if (currentLobby && currentLobby.started) {
            const player = currentLobby.players.get(playerId);
            if (player) {
              player.x = msg.x;
              player.y = msg.y;
              player.z = msg.z;
              player.yaw = msg.yaw;
              player.pitch = msg.pitch;
              
              currentLobby.broadcast({
                type: 'player_moved',
                playerId: playerId,
                x: msg.x, y: msg.y, z: msg.z,
                yaw: msg.yaw, pitch: msg.pitch,
                sneaking: msg.sneaking || false
              }, playerId);
            }
          }
          break;

        case 'block_break':
          if (currentLobby && currentLobby.started) {
            currentLobby.broadcast({
              type: 'block_broken',
              x: msg.x, y: msg.y, z: msg.z,
              playerId: playerId
            }, playerId);
          }
          break;

        case 'block_place':
          if (currentLobby && currentLobby.started) {
            currentLobby.broadcast({
              type: 'block_placed',
              x: msg.x, y: msg.y, z: msg.z,
              blockType: msg.blockType,
              playerId: playerId
            }, playerId);
          }
          break;

        case 'item_pickup':
          if (currentLobby && currentLobby.started) {
            currentLobby.broadcast({
              type: 'item_picked',
              itemId: msg.itemId,
              playerId: playerId
            }, playerId);
          }
          break;
      }
    } catch (e) {
      console.error('❌ Error:', e);
    }
  });

  ws.on('close', () => {
    if (currentLobby && playerId) {
      currentLobby.removePlayer(playerId);
      currentLobby.broadcast({
        type: 'player_left',
        players: currentLobby.getPlayerList()
      });
      
      if (currentLobby.players.size === 0) {
        lobbies.delete(currentLobby.id);
        console.log(`🗑️  Lobby ${currentLobby.id} gelöscht`);
      }
    }
    console.log('❌ Client disconnected');
  });
});

function generateSpawnPositions(count, gameMode) {
  const positions = [];
  
  if (gameMode === GAME_MODES.ONEBLOCK) {
    // Alle spawnen auf dem gleichen Block
    for (let i = 0; i < count; i++) {
      positions.push({ x: 16.5, y: 65, z: 16.5 });
    }
  } else if (gameMode === GAME_MODES.SKYBLOCK) {
    // Kleine Insel
    const radius = 3;
    const angleStep = (Math.PI * 2) / count;
    for (let i = 0; i < count; i++) {
      const angle = angleStep * i;
      positions.push({
        x: 16 + Math.cos(angle) * radius,
        y: 65,
        z: 16 + Math.sin(angle) * radius
      });
    }
  } else {
    // Normal/Flat
    const radius = 5;
    const angleStep = (Math.PI * 2) / count;
    for (let i = 0; i < count; i++) {
      const angle = angleStep * i;
      positions.push({
        x: 16 + Math.cos(angle) * radius,
        y: 20,
        z: 16 + Math.sin(angle) * radius
      });
    }
  }
  
  return positions;
}

server.listen(PORT, () => {
  console.log(`🚀 Server läuft auf Port ${PORT}`);
  console.log(`🌐 Öffne: http://localhost:${PORT}`);
});