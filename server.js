import express from 'express';
import { WebSocketServer } from 'ws';
import { createServer } from 'http';

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 4;

app.use(express.static('.'));

const lobbies = new Map();

class Lobby {
  constructor(id) {
    this.id = id;
    this.players = new Map();
    this.world = null;
    this.seed = '';
    this.size = 32;
    this.started = false;
    this.host = null;
  }

  addPlayer(ws, name) {
    if (this.players.size >= MAX_PLAYERS) return false;
    
    const playerId = generateId();
    const player = {
      id: playerId,
      name: name,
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
}

function generateId() {
  return Math.random().toString(36).substr(2, 9);
}

wss.on('connection', (ws) => {
  console.log('Client connected');
  
  let currentLobby = null;
  let playerId = null;

  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data);
      
      switch(msg.type) {
        case 'create_lobby':
          const lobbyId = generateId();
          const lobby = new Lobby(lobbyId);
          lobbies.set(lobbyId, lobby);
          playerId = lobby.addPlayer(ws, msg.name || 'Player');
          currentLobby = lobby;
          
          ws.send(JSON.stringify({
            type: 'lobby_created',
            lobbyId: lobbyId,
            playerId: playerId,
            isHost: true
          }));
          break;

        case 'join_lobby':
          const targetLobby = lobbies.get(msg.lobbyId);
          if (!targetLobby) {
            ws.send(JSON.stringify({ type: 'error', message: 'Lobby nicht gefunden' }));
            return;
          }
          
          if (targetLobby.players.size >= MAX_PLAYERS) {
            ws.send(JSON.stringify({ type: 'error', message: 'Lobby voll' }));
            return;
          }
          
          playerId = targetLobby.addPlayer(ws, msg.name || 'Player');
          currentLobby = targetLobby;
          
          ws.send(JSON.stringify({
            type: 'lobby_joined',
            lobbyId: msg.lobbyId,
            playerId: playerId,
            isHost: false
          }));
          
          currentLobby.broadcast({
            type: 'player_joined',
            playerId: playerId,
            name: msg.name,
            playerCount: currentLobby.players.size
          });
          break;

        case 'player_ready':
          if (currentLobby) {
            const player = currentLobby.players.get(playerId);
            if (player) {
              player.ready = msg.ready;
              currentLobby.broadcast({
                type: 'player_ready_update',
                playerId: playerId,
                ready: msg.ready,
                allReady: currentLobby.allReady()
              });
            }
          }
          break;

        case 'start_game':
          if (currentLobby && currentLobby.host === playerId && currentLobby.allReady()) {
            currentLobby.started = true;
            currentLobby.seed = msg.seed || String(Date.now());
            currentLobby.size = msg.size || 32;
            
            const spawnPositions = generateSpawnPositions(currentLobby.players.size);
            let idx = 0;
            
            const playerData = [];
            currentLobby.players.forEach((p, id) => {
              p.x = spawnPositions[idx].x;
              p.y = spawnPositions[idx].y;
              p.z = spawnPositions[idx].z;
              playerData.push({
                id: id,
                name: p.name,
                x: p.x, y: p.y, z: p.z
              });
              idx++;
            });
            
            currentLobby.broadcast({
              type: 'game_start',
              seed: currentLobby.seed,
              size: currentLobby.size,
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
                yaw: msg.yaw, pitch: msg.pitch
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
      console.error('Error:', e);
    }
  });

  ws.on('close', () => {
    if (currentLobby && playerId) {
      currentLobby.removePlayer(playerId);
      currentLobby.broadcast({
        type: 'player_left',
        playerId: playerId,
        playerCount: currentLobby.players.size
      });
      
      if (currentLobby.players.size === 0) {
        lobbies.delete(currentLobby.id);
      }
    }
    console.log('Client disconnected');
  });
});

function generateSpawnPositions(count) {
  const positions = [];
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
  
  return positions;
}

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});