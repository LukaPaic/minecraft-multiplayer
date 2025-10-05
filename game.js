// game.js v4.0 - MULTIPLAYER EDITION
import * as THREE from 'https://unpkg.com/three@0.152.2/build/three.module.js';

const MAX_SIZE = 64;
const CHUNK_SIZE = 16;
const GRAVITY = 24.0;
const JUMP_FORCE = 7.5;
const WALK_SPEED = 6.0;
const SNEAK_SPEED = 2.5;
const FLY_SPEED = 15.0;
const PLAYER_HEIGHT = 1.7;
const PLAYER_RADIUS = 0.3;
const REACH_DISTANCE = 6;
const MAX_VELOCITY_Y = 50;
const PICKUP_DISTANCE = 2.0;
const INVENTORY_SIZE = 32;
const HOTBAR_SIZE = 6;

const BLOCK = { 
  AIR:0, GRASS:1, DIRT:2, STONE:3, WOOD:4, LEAVES:5, 
  PLANK:6, SAND:7, WATER:8, COAL:9, IRON:10, GOLD:11 
};

const BLOCK_NAMES = {
  [BLOCK.GRASS]: '🌱 Gras',
  [BLOCK.DIRT]: '🟫 Erde',
  [BLOCK.STONE]: '🪨 Stein',
  [BLOCK.PLANK]: '🪵 Bretter',
  [BLOCK.SAND]: '🏖 Sand',
  [BLOCK.COAL]: '⚫ Kohle',
  [BLOCK.WOOD]: '🌳 Holz',
  [BLOCK.LEAVES]: '🍃 Laub',
  [BLOCK.IRON]: '⚙️ Eisen',
  [BLOCK.GOLD]: '💰 Gold'
};

const RECIPES = [
  { input: [[BLOCK.WOOD, 4]], output: [BLOCK.PLANK, 4] },
  { input: [[BLOCK.DIRT, 2]], output: [BLOCK.GRASS, 1] },
  { input: [[BLOCK.STONE, 3]], output: [BLOCK.COAL, 1] }
];

// Globals
let scene, camera, renderer, clock;
let world = null;
let chunks = new Map();
let SIZE = 32;
let materials = {};
let player = {
  x:0, y:0, z:0, 
  yaw:0, pitch:0, 
  velY:0,
  height:PLAYER_HEIGHT, 
  radius:PLAYER_RADIUS,
  onGround:false,
  flying:false,
  health:10,
  hunger:10,
  canJump: true
};
let keys = {};
let mouseButtons = {};
let inventory = new Array(INVENTORY_SIZE).fill(null).map(() => ({ type: BLOCK.AIR, count: 0 }));
let selectedSlot = 0;
let mobs = [];
let items = [];
let rng = Math.random;
let settings = {
  shadows:true,
  particles:true,
  fog:true,
  renderDistance:48,
  mouseSensitivity:0.002
};
let debugMode = false;

// Multiplayer
let ws = null;
let lobbyId = null;
let playerId = null;
let isHost = false;
let otherPlayers = new Map();
let playerName = '';

// UI State
let inventoryOpen = false;

// Utilities
function mkSeed(seedStr){
  let h = 2166136261 >>> 0;
  for(let i=0;i<seedStr.length;i++){ 
    h = Math.imul(h ^ seedStr.charCodeAt(i), 16777619); 
  }
  return function(){ 
    h += 0x6D2B79F5; 
    let t = Math.imul(h ^ h >>> 15, 1 | h); 
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t); 
    return ((t ^ t >>> 14) >>> 0) / 4294967296; 
  };
}

function inBounds(x,y,z){ 
  return x>=0 && x<SIZE && y>=0 && y<SIZE && z>=0 && z<SIZE; 
}

function getChunkKey(cx,cy,cz){ 
  return `${cx},${cy},${cz}`; 
}

function worldToChunk(x,y,z){
  return [
    Math.floor(x/CHUNK_SIZE),
    Math.floor(y/CHUNK_SIZE),
    Math.floor(z/CHUNK_SIZE)
  ];
}

// Textures
function makeTexture(color, pattern){
  const c = document.createElement('canvas'); 
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color; 
  ctx.fillRect(0,0,64,64);
  
  if(pattern==='grass'){
    ctx.fillStyle='#2f5b14'; 
    for(let i=0;i<800;i++) 
      ctx.fillRect(Math.random()*64, Math.random()*48, 1, 1);
    ctx.fillStyle='rgba(0,0,0,0.08)'; 
    ctx.fillRect(0,48,64,16);
  }
  
  if(pattern==='dirt'){
    for(let x=0;x<64;x++) for(let y=0;y<64;y++){
      if(Math.random()<0.1) ctx.fillStyle='rgba(0,0,0,0.06)';
      else ctx.fillStyle=color;
      ctx.fillRect(x,y,1,1);
    }
  }
  
  if(pattern==='wood'){
    for(let y=0;y<64;y+=6){
      ctx.fillStyle='#8b5a2b'; 
      ctx.fillRect(0,y,64,3);
    }
  }
  
  if(pattern==='ore'){
    ctx.fillStyle='rgba(50,50,50,0.3)';
    for(let i=0;i<100;i++){
      ctx.fillRect(Math.random()*60+2, Math.random()*60+2, 2, 2);
    }
  }
  
  const tx = new THREE.CanvasTexture(c);
  tx.magFilter = THREE.NearestFilter;
  tx.minFilter = THREE.NearestMipMapNearestFilter;
  return tx;
}

function initMaterials(){
  materials[BLOCK.GRASS] = new THREE.MeshLambertMaterial({ map: makeTexture('#63c54a','grass') });
  materials[BLOCK.DIRT] = new THREE.MeshLambertMaterial({ map: makeTexture('#8b6f47','dirt') });
  materials[BLOCK.STONE] = new THREE.MeshLambertMaterial({ map: makeTexture('#8c8c8c','dirt') });
  materials[BLOCK.WOOD] = new THREE.MeshLambertMaterial({ map: makeTexture('#8b5a2b','wood') });
  materials[BLOCK.LEAVES] = new THREE.MeshLambertMaterial({ map: makeTexture('#4fa84f','grass'), transparent:true, opacity:0.85 });
  materials[BLOCK.PLANK] = new THREE.MeshLambertMaterial({ map: makeTexture('#c79b6b','dirt') });
  materials[BLOCK.SAND] = new THREE.MeshLambertMaterial({ map: makeTexture('#ddc390','dirt') });
  materials[BLOCK.COAL] = new THREE.MeshLambertMaterial({ map: makeTexture('#2a2a2a','ore') });
  materials[BLOCK.IRON] = new THREE.MeshLambertMaterial({ map: makeTexture('#b87333','ore') });
  materials[BLOCK.GOLD] = new THREE.MeshLambertMaterial({ map: makeTexture('#ffd700','ore') });
}

// Three.js Init
function initThree(){
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87ceeb);
  
  if(settings.fog){
    scene.fog = new THREE.Fog(0x87ceeb, 1, settings.renderDistance * 1.2);
  }
  
  camera = new THREE.PerspectiveCamera(75, innerWidth/innerHeight, 0.1, settings.renderDistance * 1.5);
  
  renderer = new THREE.WebGLRenderer({ antialias:true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = settings.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  document.body.appendChild(renderer.domElement);
  
  clock = new THREE.Clock();

  window.addEventListener('resize', ()=>{
    camera.aspect = innerWidth/innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  scene.add(new THREE.AmbientLight(0xffffff, 0.5));
  
  const sun = new THREE.DirectionalLight(0xffffff, 0.8);
  sun.position.set(50, 100, 50);
  sun.castShadow = settings.shadows;
  if(settings.shadows){
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 200;
    sun.shadow.camera.left = -50;
    sun.shadow.camera.right = 50;
    sun.shadow.camera.top = 50;
    sun.shadow.camera.bottom = -50;
  }
  scene.add(sun);

  renderer.domElement.addEventListener('click', ()=> {
    if(document.getElementById('overlay').style.display !== 'none') return;
    if(inventoryOpen) return;
    renderer.domElement.requestPointerLock?.();
  });
}

// World Generation
function generateWorld(seedStr){
  rng = mkSeed(seedStr || String(Math.floor(Math.random()*999999)));
  SIZE = Math.max(16, Math.min(MAX_SIZE, SIZE));
  
  world = new Array(SIZE);
  for(let x=0;x<SIZE;x++){
    world[x] = new Array(SIZE);
    for(let y=0;y<SIZE;y++){
      world[x][y] = new Array(SIZE).fill(BLOCK.AIR);
    }
  }

  const base = Math.floor(SIZE * 0.2);
  
  for(let x=0;x<SIZE;x++){
    for(let z=0;z<SIZE;z++){
      const nx = x / SIZE, nz = z / SIZE;
      
      const hNoise = 
        Math.sin((nx+0.1)*7.3) * 0.6 +
        Math.cos((nz+0.3)*5.8) * 0.5 +
        Math.sin((nx+nz)*12.0) * 0.3 +
        (rng()-0.5) * 0.8;
      
      const h = Math.max(1, Math.floor(base + hNoise * 4));
      
      const biome = (nx + nz) > 1.0 ? 'desert' : 'plains';
      
      for(let y=0; y<=h; y++){
        let t = BLOCK.DIRT;
        
        if(y === h){
          t = biome === 'desert' ? BLOCK.SAND : BLOCK.GRASS;
        } else if(y < 2){
          t = BLOCK.STONE;
        } else if(y < 4){
          if(rng() < 0.02) t = BLOCK.COAL;
          else if(rng() < 0.005) t = BLOCK.IRON;
          else if(rng() < 0.001) t = BLOCK.GOLD;
          else t = BLOCK.STONE;
        }
        
        world[x][y][z] = t;
      }
      
      if(rng() < 0.02){
        const caveH = Math.floor(h * 0.6);
        for(let y=Math.max(1,caveH-2); y<=caveH+2; y++){
          if(inBounds(x,y,z)) world[x][y][z] = BLOCK.AIR;
        }
      }
    }
  }

  const treeCount = Math.max(8, Math.floor(SIZE * SIZE * 0.025));
  for(let i=0; i<treeCount; i++){
    const tx = Math.floor(rng()*SIZE);
    const tz = Math.floor(rng()*SIZE);
    const top = highestAt(tx,tz);
    if(top > 2 && top < SIZE-8 && rng() < 0.9){
      placeTree(tx, top+1, tz);
    }
  }
}

function highestAt(x,z){
  if(!inBounds(x,0,z)) return 0;
  for(let y=SIZE-1; y>=0; y--){
    if(world[x][y][z] !== BLOCK.AIR) return y;
  }
  return 0;
}

function placeTree(x,y,z){
  const h = 4 + Math.floor(rng()*3);
  
  for(let i=0; i<h; i++){
    if(inBounds(x,y+i,z)) world[x][y+i][z] = BLOCK.WOOD;
  }
  
  for(let dx=-2; dx<=2; dx++){
    for(let dz=-2; dz<=2; dz++){
      for(let dy=-1; dy<=2; dy++){
        const lx = x+dx, ly = y+h+dy, lz = z+dz;
        const dist = Math.abs(dx) + Math.abs(dz) + Math.abs(dy);
        if(inBounds(lx,ly,lz) && dist < 5 && rng() < 0.85){
          if(world[lx][ly][lz] === BLOCK.AIR){
            world[lx][ly][lz] = BLOCK.LEAVES;
          }
        }
      }
    }
  }
}

// Chunk System
const boxGeo = new THREE.BoxGeometry(1,1,1);

class Chunk {
  constructor(cx, cy, cz){
    this.cx = cx;
    this.cy = cy;
    this.cz = cz;
    this.meshes = {};
    this.dirty = true;
  }
  
  dispose(){
    for(const type in this.meshes){
      const mesh = this.meshes[type];
      if(mesh.geometry) mesh.geometry.dispose();
      scene.remove(mesh);
    }
    this.meshes = {};
  }
  
  rebuild(){
    this.dispose();
    
    const startX = this.cx * CHUNK_SIZE;
    const startY = this.cy * CHUNK_SIZE;
    const startZ = this.cz * CHUNK_SIZE;
    
    const endX = Math.min(SIZE, startX + CHUNK_SIZE);
    const endY = Math.min(SIZE, startY + CHUNK_SIZE);
    const endZ = Math.min(SIZE, startZ + CHUNK_SIZE);
    
    const counts = {};
    for(let x=startX; x<endX; x++){
      for(let y=startY; y<endY; y++){
        for(let z=startZ; z<endZ; z++){
          const t = world[x][y][z];
          if(t !== BLOCK.AIR){
            counts[t] = (counts[t] || 0) + 1;
          }
        }
      }
    }
    
    for(const typeStr in counts){
      const type = Number(typeStr);
      const mat = materials[type] || materials[BLOCK.DIRT];
      
      const instances = [];
      
      for(let x=startX; x<endX; x++){
        for(let y=startY; y<endY; y++){
          for(let z=startZ; z<endZ; z++){
            if(world[x][y][z] === type){
              if(isVisible(x,y,z)){
                instances.push({x,y,z});
              }
            }
          }
        }
      }
      
      if(instances.length > 0){
        const instMesh = new THREE.InstancedMesh(boxGeo, mat, instances.length);
        instMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        instMesh.castShadow = settings.shadows;
        instMesh.receiveShadow = settings.shadows;
        
        const matrix = new THREE.Matrix4();
        instances.forEach((pos, idx) => {
          matrix.makeTranslation(pos.x+0.5, pos.y+0.5, pos.z+0.5);
          instMesh.setMatrixAt(idx, matrix);
        });
        
        instMesh.instanceMatrix.needsUpdate = true;
        scene.add(instMesh);
        this.meshes[type] = instMesh;
      }
    }
    
    this.dirty = false;
  }
}

function isVisible(x,y,z){
  const neighbors = [
    [x+1,y,z], [x-1,y,z],
    [x,y+1,z], [x,y-1,z],
    [x,y,z+1], [x,y,z-1]
  ];
  
  for(const [nx,ny,nz] of neighbors){
    if(!inBounds(nx,ny,nz)) return true;
    if(world[nx][ny][nz] === BLOCK.AIR) return true;
  }
  
  return false;
}

function buildChunks(){
  for(const [key, chunk] of chunks){
    chunk.dispose();
  }
  chunks.clear();
  
  const chunksX = Math.ceil(SIZE / CHUNK_SIZE);
  const chunksY = Math.ceil(SIZE / CHUNK_SIZE);
  const chunksZ = Math.ceil(SIZE / CHUNK_SIZE);
  
  for(let cx=0; cx<chunksX; cx++){
    for(let cy=0; cy<chunksY; cy++){
      for(let cz=0; cz<chunksZ; cz++){
        const key = getChunkKey(cx,cy,cz);
        const chunk = new Chunk(cx,cy,cz);
        chunks.set(key, chunk);
      }
    }
  }
  
  for(const [key, chunk] of chunks){
    chunk.rebuild();
  }
}

function updateBlockAtPosition(x,y,z){
  const [cx,cy,cz] = worldToChunk(x,y,z);
  markChunkDirty(cx,cy,cz);
  
  const localX = x % CHUNK_SIZE;
  const localY = y % CHUNK_SIZE;
  const localZ = z % CHUNK_SIZE;
  
  if(localX === 0) markChunkDirty(cx-1, cy, cz);
  if(localX === CHUNK_SIZE-1) markChunkDirty(cx+1, cy, cz);
  if(localY === 0) markChunkDirty(cx, cy-1, cz);
  if(localY === CHUNK_SIZE-1) markChunkDirty(cx, cy+1, cz);
  if(localZ === 0) markChunkDirty(cx, cy, cz-1);
  if(localZ === CHUNK_SIZE-1) markChunkDirty(cx, cy, cz+1);
}

function markChunkDirty(cx,cy,cz){
  const key = getChunkKey(cx,cy,cz);
  const chunk = chunks.get(key);
  if(chunk) chunk.dirty = true;
}

// Item Drops
class DroppedItem {
  constructor(x, y, z, type, id){
    this.x = x;
    this.y = y;
    this.z = z;
    this.type = type;
    this.id = id || generateItemId();
    this.velY = 0.2;
    this.rotation = Math.random() * Math.PI * 2;
    this.bobTime = Math.random() * 10;
    
    const geo = new THREE.BoxGeometry(0.3, 0.3, 0.3);
    const mat = materials[type] || materials[BLOCK.DIRT];
    this.mesh = new THREE.Mesh(geo, mat.clone());
    this.mesh.position.set(x, y, z);
    this.mesh.castShadow = true;
    scene.add(this.mesh);
  }
  
  update(dt){
    this.velY -= GRAVITY * dt * 0.5;
    
    const nextY = this.y + this.velY * dt;
    const fx = Math.floor(this.x);
    const fy = Math.floor(nextY);
    const fz = Math.floor(this.z);
    
    if(inBounds(fx,fy,fz) && world[fx][fy][fz] !== BLOCK.AIR){
      this.y = fy + 1.3;
      this.velY = 0;
} else {
      this.y = nextY;
    }
    
    if(this.y < 0) {
      this.y = highestAt(fx, fz) + 1.3;
      this.velY = 0;
    }
    
    this.bobTime += dt * 3;
    this.rotation += dt * 2;
    
    const bob = Math.sin(this.bobTime) * 0.1;
    this.mesh.position.set(this.x, this.y + bob, this.z);
    this.mesh.rotation.y = this.rotation;
    
    const dist = Math.hypot(
      this.x - player.x,
      this.y - player.y - player.height/2,
      this.z - player.z
    );
    
    return dist < PICKUP_DISTANCE;
  }
  
  dispose(){
    scene.remove(this.mesh);
    if(this.mesh.geometry) this.mesh.geometry.dispose();
    if(this.mesh.material) this.mesh.material.dispose();
  }
}

let itemIdCounter = 0;
function generateItemId(){ return `item_${itemIdCounter++}_${Date.now()}`; }

function spawnItem(x, y, z, type){
  const item = new DroppedItem(x, y, z, type);
  items.push(item);
  return item.id;
}

function updateItems(dt){
  for(let i = items.length - 1; i >= 0; i--){
    const item = items[i];
    const shouldPickup = item.update(dt);
    
    if(shouldPickup){
      addToInventory(item.type, 1);
      playSound('pickup');
      
      if(ws && ws.readyState === 1){
        ws.send(JSON.stringify({
          type: 'item_pickup',
          itemId: item.id
        }));
      }
      
      item.dispose();
      items.splice(i, 1);
    }
  }
}

// Collision
function aabbCollidesAt(x, y, z){
  const r = player.radius;
  const h = player.height;
  
  const minX = Math.floor(x - r);
  const maxX = Math.floor(x + r);
  const minY = Math.floor(y);
  const maxY = Math.floor(y + h - 0.01);
  const minZ = Math.floor(z - r);
  const maxZ = Math.floor(z + r);
  
  for(let xx=minX; xx<=maxX; xx++){
    for(let yy=minY; yy<=maxY; yy++){
      for(let zz=minZ; zz<=maxZ; zz++){
        if(!inBounds(xx,yy,zz)) return true;
        if(world[xx][yy][zz] !== BLOCK.AIR) return true;
      }
    }
  }
  
  return false;
}

// Player Movement
let lastPositionUpdate = 0;
function movePlayer(dt){
  const forward = (keys['KeyW']?1:0) - (keys['KeyS']?1:0);
  const strafe = (keys['KeyD']?1:0) - (keys['KeyA']?1:0);
  const sneaking = keys['ShiftLeft'] || keys['ShiftRight'];
  
  const inputLength = Math.hypot(forward, strafe);
  const normFwd = inputLength > 0 ? forward/inputLength : 0;
  const normStr = inputLength > 0 ? strafe/inputLength : 0;
  
  let speed = player.flying ? FLY_SPEED : (sneaking ? SNEAK_SPEED : WALK_SPEED);
  
  if(player.flying){
    player.velY = ((keys['Space']?1:0) - (sneaking?1:0)) * speed;
  }
  
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  
  const vx = (-sin * normFwd + cos * normStr) * speed * dt;
  const vz = (-cos * normFwd - sin * normStr) * speed * dt;
  
  const steps = 4;
  for(let i=1; i<=steps; i++){
    if(!aabbCollidesAt(player.x + vx/steps, player.y, player.z)){
      player.x += vx/steps;
    }
  }
  for(let i=1; i<=steps; i++){
    if(!aabbCollidesAt(player.x, player.y, player.z + vz/steps)){
      player.z += vz/steps;
    }
  }
  
  if(!player.flying){
    player.velY -= GRAVITY * dt;
    player.velY = Math.max(-MAX_VELOCITY_Y, Math.min(MAX_VELOCITY_Y, player.velY));
    
    const nextY = player.y + player.velY * dt;
    if(!aabbCollidesAt(player.x, nextY, player.z)){
      player.y = nextY;
      player.onGround = false;
    } else {
      if(player.velY < 0){
        player.onGround = true;
        player.y = Math.floor(player.y);
      }
      player.velY = 0;
    }
  } else {
    player.y += player.velY * dt;
    player.onGround = false;
  }
  
  if(player.onGround && keys['Space'] && player.canJump){
    player.velY = JUMP_FORCE;
    player.onGround = false;
    player.canJump = false;
    playSound('jump');
  }
  
  if(!keys['Space']) player.canJump = true;
  
  player.x = Math.max(player.radius, Math.min(SIZE-player.radius, player.x));
  player.z = Math.max(player.radius, Math.min(SIZE-player.radius, player.z));
  
  camera.position.set(
    player.x, 
    player.y + player.height/2 - (sneaking && !player.flying ? 0.3 : 0), 
    player.z
  );
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
  
  document.getElementById('pos').textContent = `${player.x.toFixed(1)}, ${player.y.toFixed(1)}, ${player.z.toFixed(1)}`;
  document.getElementById('velocity').textContent = Math.abs(player.velY).toFixed(2);
  
  // Network sync
  const now = Date.now();
  if(ws && ws.readyState === 1 && now - lastPositionUpdate > 50){
    ws.send(JSON.stringify({
      type: 'player_move',
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: player.yaw,
      pitch: player.pitch
    }));
    lastPositionUpdate = now;
  }
}

// Raycasting
function raycastVoxel(maxDist=REACH_DISTANCE){
  const origin = new THREE.Vector3(player.x, player.y + player.height/2, player.z);
  const dir = new THREE.Vector3(0, 0, -1)
    .applyEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ'))
    .normalize();
  
  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);
  
  const stepX = dir.x > 0 ? 1 : (dir.x < 0 ? -1 : 0);
  const stepY = dir.y > 0 ? 1 : (dir.y < 0 ? -1 : 0);
  const stepZ = dir.z > 0 ? 1 : (dir.z < 0 ? -1 : 0);
  
  const tDeltaX = dir.x !== 0 ? Math.abs(1 / dir.x) : Infinity;
  const tDeltaY = dir.y !== 0 ? Math.abs(1 / dir.y) : Infinity;
  const tDeltaZ = dir.z !== 0 ? Math.abs(1 / dir.z) : Infinity;
  
  let tMaxX = intbound(origin.x, dir.x);
  let tMaxY = intbound(origin.y, dir.y);
  let tMaxZ = intbound(origin.z, dir.z);
  
  let dist = 0;
  let lastX = x, lastY = y, lastZ = z;
  
  while(dist <= maxDist){
    if(inBounds(x, y, z) && world[x][y][z] !== BLOCK.AIR){
      return { bx: x, by: y, bz: z, lastX, lastY, lastZ };
    }
    
    lastX = x; lastY = y; lastZ = z;
    
    if(tMaxX < tMaxY){
      if(tMaxX < tMaxZ){
        x += stepX; dist = tMaxX; tMaxX += tDeltaX;
      } else {
        z += stepZ; dist = tMaxZ; tMaxZ += tDeltaZ;
      }
    } else {
      if(tMaxY < tMaxZ){
        y += stepY; dist = tMaxY; tMaxY += tDeltaY;
      } else {
        z += stepZ; dist = tMaxZ; tMaxZ += tDeltaZ;
      }
    }
  }
  
  return null;
}

function intbound(s, ds){
  if(ds === 0) return Infinity;
  if(ds > 0) return (Math.ceil(s) - s) / ds;
  else return (s - Math.floor(s)) / -ds;
}

// Block Interaction
function breakBlockAtVoxel(){
  const hit = raycastVoxel();
  if(!hit) return;
  
  const {bx, by, bz} = hit;
  const blockType = world[bx][by][bz];
  
  world[bx][by][bz] = BLOCK.AIR;
  updateBlockAtPosition(bx, by, bz);
  
  spawnItem(bx + 0.5, by + 0.5, bz + 0.5, blockType);
  playSound('break');
  
  if(ws && ws.readyState === 1){
    ws.send(JSON.stringify({
      type: 'block_break',
      x: bx, y: by, z: bz
    }));
  }
  
  if(settings.particles) spawnParticles(bx+0.5, by+0.5, bz+0.5);
}

function placeBlockAtVoxel(){
  const hit = raycastVoxel();
  if(!hit) return;
  
  const hotbarSlot = inventory[selectedSlot];
  if(!hotbarSlot || hotbarSlot.type === BLOCK.AIR || hotbarSlot.count === 0){
    showStatus('Kein Block zum Platzieren!', 1000);
    return;
  }
  
  const selType = hotbarSlot.type;
  const {lastX, lastY, lastZ} = hit;
  
  if(inBounds(lastX, lastY, lastZ) && world[lastX][lastY][lastZ] === BLOCK.AIR){
    world[lastX][lastY][lastZ] = selType;
    const nowCollides = aabbCollidesAt(player.x, player.y, player.z);
    world[lastX][lastY][lastZ] = BLOCK.AIR;
    
    if(!nowCollides){
      world[lastX][lastY][lastZ] = selType;
      updateBlockAtPosition(lastX, lastY, lastZ);
      removeFromInventory(selectedSlot, 1);
      playSound('place');
      
      if(ws && ws.readyState === 1){
        ws.send(JSON.stringify({
          type: 'block_place',
          x: lastX, y: lastY, z: lastZ,
          blockType: selType
        }));
      }
    } else {
      showStatus('Hier kannst du nicht platzieren!', 1000);
    }
  }
}

// Particles
function spawnParticles(x, y, z, count=8){
  if(!settings.particles) return;
  
  for(let i=0; i<count; i++){
    const particle = document.createElement('div');
    particle.className = 'particle';
    
    const screenPos = worldToScreen(x, y, z);
    if(!screenPos) continue;
    
    particle.style.left = screenPos.x + (Math.random()-0.5)*30 + 'px';
    particle.style.top = screenPos.y + (Math.random()-0.5)*30 + 'px';
    particle.style.background = `hsl(${Math.random()*360}, 70%, 60%)`;
    
    document.body.appendChild(particle);
    setTimeout(() => particle.remove(), 1000);
  }
}

function worldToScreen(x, y, z){
  const vec = new THREE.Vector3(x, y, z);
  vec.project(camera);
  if(vec.z > 1) return null;
  return {
    x: (vec.x + 1) / 2 * innerWidth,
    y: (-vec.y + 1) / 2 * innerHeight
  };
}

// Inventory System (32 Slots)
function addToInventory(type, amount){
  if(type === BLOCK.AIR) return;
  
  for(let i=0; i<INVENTORY_SIZE; i++){
    if(inventory[i].type === type){
      inventory[i].count += amount;
      updateInventoryUI();
      return;
    }
  }
  
  for(let i=0; i<INVENTORY_SIZE; i++){
    if(inventory[i].type === BLOCK.AIR || inventory[i].count === 0){
      inventory[i].type = type;
      inventory[i].count = amount;
      updateInventoryUI();
      return;
    }
  }
  
  showStatus('Inventar voll!', 1500);
}

function removeFromInventory(slotIndex, amount){
  if(slotIndex >= INVENTORY_SIZE) return;
  
  inventory[slotIndex].count = Math.max(0, inventory[slotIndex].count - amount);
  if(inventory[slotIndex].count === 0){
    inventory[slotIndex].type = BLOCK.AIR;
  }
  updateInventoryUI();
}

function updateInventoryUI(){
  updateHotbarUI();
  if(inventoryOpen) updateFullInventoryUI();
}

function updateHotbarUI(){
  const hotbar = document.getElementById('hotbar');
  if(!hotbar) return;
  
  hotbar.innerHTML = '';
  
  for(let i=0; i<HOTBAR_SIZE; i++){
    const slot = inventory[i];
    
    const div = document.createElement('div');
    div.className = 'slot' + (i === selectedSlot ? ' selected' : '');
    div.dataset.idx = i;
    
    const keyDiv = document.createElement('div');
    keyDiv.className = 'key';
    keyDiv.textContent = i + 1;
    
    if(slot.type !== BLOCK.AIR && slot.count > 0){
      const nameDiv = document.createElement('div');
      nameDiv.className = 'blockname';
      nameDiv.textContent = BLOCK_NAMES[slot.type] || `Block ${slot.type}`;
      
      const countDiv = document.createElement('div');
      countDiv.className = 'count';
      countDiv.textContent = slot.count;
      
      div.appendChild(nameDiv);
      div.appendChild(countDiv);
    }
    
    div.appendChild(keyDiv);
    
    div.addEventListener('click', () => {
      selectedSlot = i;
      updateInventoryUI();
    });
    
    hotbar.appendChild(div);
  }
}

function updateFullInventoryUI(){
  const grid = document.getElementById('inventoryGrid');
  if(!grid) return;
  
  grid.innerHTML = '';
  
  for(let i=0; i<INVENTORY_SIZE; i++){
    const slot = inventory[i];
    
    const div = document.createElement('div');
    div.className = 'inventory-slot';
    if(i < HOTBAR_SIZE) div.classList.add('hotbar-highlight');
    div.dataset.idx = i;
    
    if(slot.type !== BLOCK.AIR && slot.count > 0){
      const nameDiv = document.createElement('div');
      nameDiv.className = 'slot-name';
      nameDiv.textContent = BLOCK_NAMES[slot.type] || `Block ${slot.type}`;
      
      const countDiv = document.createElement('div');
      countDiv.className = 'slot-count';
      countDiv.textContent = slot.count;
      
      div.appendChild(nameDiv);
      div.appendChild(countDiv);
    }
    
    div.addEventListener('click', () => {
      if(i < HOTBAR_SIZE){
        selectedSlot = i;
        updateInventoryUI();
      }
    });
    
    grid.appendChild(div);
  }
}

// Crafting
function openInventory(){
  inventoryOpen = true;
  document.getElementById('inventoryMenu').classList.remove('hidden');
  updateFullInventoryUI();
  updateRecipes();
  document.exitPointerLock();
}

function closeInventory(){
  inventoryOpen = false;
  document.getElementById('inventoryMenu').classList.add('hidden');
}

function updateRecipes(){
  const recipes = document.getElementById('recipes');
  recipes.innerHTML = '';
  
  for(const recipe of RECIPES){
    const div = document.createElement('div');
    div.className = 'recipe';
    
    let canCraft = true;
    for(const [type, amt] of recipe.input){
      let total = 0;
      for(const slot of inventory){
        if(slot.type === type) total += slot.count;
      }
      if(total < amt){
        canCraft = false;
        break;
      }
    }
    
    if(!canCraft) div.classList.add('disabled');
    
    const inputStr = recipe.input.map(([t,a]) => `${a}x ${BLOCK_NAMES[t]}`).join(' + ');
    const outputStr = `${recipe.output[1]}x ${BLOCK_NAMES[recipe.output[0]]}`;
    
    div.innerHTML = `<strong>${inputStr}</strong> → ${outputStr}`;
    
    div.addEventListener('click', () => {
      if(canCraft){
        for(const [type, amt] of recipe.input){
          let remaining = amt;
          for(let i=0; i<INVENTORY_SIZE && remaining > 0; i++){
            if(inventory[i].type === type){
              const take = Math.min(remaining, inventory[i].count);
              removeFromInventory(i, take);
              remaining -= take;
            }
          }
        }
        addToInventory(recipe.output[0], recipe.output[1]);
        playSound('place');
        updateRecipes();
      }
    });
    
    recipes.appendChild(div);
  }
}

// Other Players
class OtherPlayer {
  constructor(id, name, x, y, z){
    this.id = id;
    this.name = name;
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = 0;
    this.pitch = 0;
    
    const geo = new THREE.BoxGeometry(0.6, 1.7, 0.6);
    const mat = new THREE.MeshLambertMaterial({ color: 0x00ff00 });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.position.set(x, y + 0.85, z);
    this.mesh.castShadow = true;
    scene.add(this.mesh);
    
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 48px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(name, 128, 48);
    
    const texture = new THREE.CanvasTexture(canvas);
    const spriteMat = new THREE.SpriteMaterial({ map: texture });
    this.nameTag = new THREE.Sprite(spriteMat);
    this.nameTag.scale.set(2, 0.5, 1);
    this.nameTag.position.set(0, 2.5, 0);
    this.mesh.add(this.nameTag);
  }
  
  update(x, y, z, yaw, pitch){
    this.x = x;
    this.y = y;
    this.z = z;
    this.yaw = yaw;
    this.pitch = pitch;
    
    this.mesh.position.set(x, y + 0.85, z);
    this.mesh.rotation.y = yaw;
  }
  
  dispose(){
    scene.remove(this.mesh);
    if(this.mesh.geometry) this.mesh.geometry.dispose();
    if(this.mesh.material) this.mesh.material.dispose();
    if(this.nameTag.material.map) this.nameTag.material.map.dispose();
    if(this.nameTag.material) this.nameTag.material.dispose();
  }
}

// Multiplayer Logic
function connectToServer(){
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = window.location.host;
  
  ws = new WebSocket(`${protocol}//${host}`);
  
  ws.onopen = () => {
    console.log('Connected to server');
    showStatus('Server verbunden', 1500);
  };
  
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    
    switch(msg.type){
      case 'lobby_created':
        lobbyId = msg.lobbyId;
        playerId = msg.playerId;
        isHost = msg.isHost;
        document.getElementById('lobbyId').textContent = lobbyId;
        document.getElementById('lobbyScreen').classList.remove('hidden');
        document.getElementById('mainMenu').classList.add('hidden');
        if(isHost) document.getElementById('startButton').classList.remove('hidden');
        break;
      
      case 'lobby_joined':
        lobbyId = msg.lobbyId;
        playerId = msg.playerId;
        isHost = msg.isHost;
        document.getElementById('lobbyId').textContent = lobbyId;
        document.getElementById('lobbyScreen').classList.remove('hidden');
        document.getElementById('mainMenu').classList.add('hidden');
        break;
      
      case 'player_joined':
        showStatus(`${msg.name} ist beigetreten`, 1500);
        document.getElementById('playerCount').textContent = msg.playerCount;
        break;
      
      case 'player_ready_update':
        if(msg.allReady && isHost){
          document.getElementById('startButton').disabled = false;
        }
        break;
      
      case 'game_start':
        SIZE = msg.size;
        initMaterials();
        initThree();
        generateWorld(msg.seed);
        buildChunks();
        
        const myData = msg.players.find(p => p.id === playerId);
        if(myData){
          player.x = myData.x;
          player.y = myData.y;
          player.z = myData.z;
        }
        
        msg.players.forEach(p => {
          if(p.id !== playerId){
            const op = new OtherPlayer(p.id, p.name, p.x, p.y, p.z);
            otherPlayers.set(p.id, op);
          }
        });
        
        setupInput();
        updateInventoryUI();
        
        document.getElementById('overlay').style.display = 'none';
        document.getElementById('hud').classList.remove('hidden');
        document.getElementById('inventory').classList.remove('hidden');
        
        animate();
        showStatus('Spiel gestartet!', 2000);
        break;
      
      case 'player_moved':
        const op = otherPlayers.get(msg.playerId);
        if(op) op.update(msg.x, msg.y, msg.z, msg.yaw, msg.pitch);
        break;
      
      case 'block_broken':
        if(inBounds(msg.x, msg.y, msg.z)){
          const blockType = world[msg.x][msg.y][msg.z];
          world[msg.x][msg.y][msg.z] = BLOCK.AIR;
          updateBlockAtPosition(msg.x, msg.y, msg.z);
          spawnItem(msg.x + 0.5, msg.y + 0.5, msg.z + 0.5, blockType);
        }
        break;
      
      case 'block_placed':
        if(inBounds(msg.x, msg.y, msg.z)){
          world[msg.x][msg.y][msg.z] = msg.blockType;
          updateBlockAtPosition(msg.x, msg.y, msg.z);
        }
        break;
      
      case 'item_picked':
        const itemIndex = items.findIndex(it => it.id === msg.itemId);
        if(itemIndex !== -1){
          items[itemIndex].dispose();
          items.splice(itemIndex, 1);
        }
        break;
      
      case 'player_left':
        const leftPlayer = otherPlayers.get(msg.playerId);
        if(leftPlayer){
          leftPlayer.dispose();
          otherPlayers.delete(msg.playerId);
        }
        document.getElementById('playerCount').textContent = msg.playerCount;
        showStatus('Ein Spieler hat das Spiel verlassen', 1500);
        break;
      
      case 'error':
        showStatus(msg.message, 2000);
        break;
    }
  };
  
  ws.onerror = (error) => {
    console.error('WebSocket error:', error);
    showStatus('Verbindungsfehler', 2000);
  };
  
  ws.onclose = () => {
    console.log('Disconnected from server');
    showStatus('Verbindung getrennt', 2000);
  };
}

// Sound
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playSound(name){
  try {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    
    if(name === 'jump'){
      o.type = 'sine';
      o.frequency.value = 480;
      g.gain.value = 0.025;
    } else if(name === 'break'){
      o.type = 'square';
      o.frequency.value = 240;
      g.gain.value = 0.03;
    } else if(name === 'place'){
      o.type = 'triangle';
      o.frequency.value = 360;
      g.gain.value = 0.025;
    } else if(name === 'pickup'){
      o.type = 'sine';
      o.frequency.value = 660;
      g.gain.value = 0.02;
    }
    
    o.connect(g);
    g.connect(audioCtx.destination);
    o.start(audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.15);
    o.stop(audioCtx.currentTime + 0.17);
  } catch(e) {}
}

// UI
function showStatus(txt, ms=1800){
  const st = document.getElementById('status');
  if(!st) return;
  
  st.textContent = txt;
  st.classList.remove('hidden');
  
  clearTimeout(st._timeout);
  st._timeout = setTimeout(() => st.classList.add('hidden'), ms);
}

function updateStats(){
  const healthEl = document.getElementById('health');
  const hungerEl = document.getElementById('hunger');
  const healthBar = document.getElementById('healthBar');
  const hungerBar = document.getElementById('hungerBar');
  
  if(healthEl) healthEl.textContent = player.health;
  if(hungerEl) hungerEl.textContent = player.hunger;
  if(healthBar) healthBar.style.width = (player.health * 10) + '%';
  if(hungerBar) hungerBar.style.width = (player.hunger * 10) + '%';
}

// Main Loop
let lastTime = performance.now();
let frames = 0;
let fpsTime = 0;
let hungerTimer = 0;

function animate(){
  const now = performance.now();
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;
  
  movePlayer(dt);
  updateItems(dt);
  
  let rebuiltThisFrame = 0;
  for(const [key, chunk] of chunks){
    if(chunk.dirty && rebuiltThisFrame < 2){
      chunk.rebuild();
      rebuiltThisFrame++;
    }
  }
  
  hungerTimer += dt;
  if(hungerTimer >= 10){
    hungerTimer = 0;
    player.hunger = Math.max(0, player.hunger - 1);
    updateStats();
    
    if(player.hunger === 0){
      player.health = Math.max(0, player.health - 1);
      updateStats();
    }
  }
  
  renderer.render(scene, camera);
  
  frames++;
  fpsTime += dt;
  if(fpsTime >= 0.5){
    document.getElementById('fps').textContent = Math.round(frames / fpsTime);
    frames = 0;
    fpsTime = 0;
  }
  
  requestAnimationFrame(animate);
}

// Input
function setupInput(){
  document.addEventListener('keydown', e => {
    keys[e.code] = true;
    
    if(e.key >= '1' && e.key <= '6'){
      selectedSlot = Number(e.key) - 1;
      updateInventoryUI();
    }
    
    if(e.code === 'KeyE'){
      if(inventoryOpen) closeInventory();
      else openInventory();
    }
    
    if(e.code === 'KeyF'){
      player.flying = !player.flying;
      player.velY = 0;
      showStatus(player.flying ? 'Flugmodus AN' : 'Flugmodus AUS', 1200);
    }
    
    if(e.code === 'KeyQ'){
      const slot = inventory[selectedSlot];
      if(slot.type !== BLOCK.AIR && slot.count > 0){
        removeFromInventory(selectedSlot, 1);
        
       const dir = new THREE.Vector3(0, 0, -1)
          .applyEuler(new THREE.Euler(player.pitch, player.yaw, 0, 'YXZ'))
          .normalize();
        
        spawnItem(
          player.x + dir.x * 1.5,
          player.y + player.height/2,
          player.z + dir.z * 1.5,
          slot.type
        );
        
        playSound('break');
        showStatus('Block weggeworfen', 800);
      }
    }
  });
  
  document.addEventListener('keyup', e => {
    keys[e.code] = false;
  });
  
  document.addEventListener('pointerlockchange', () => {
    if(document.pointerLockElement === renderer.domElement){
      document.addEventListener('mousemove', onMouseMove);
    } else {
      document.removeEventListener('mousemove', onMouseMove);
    }
  });
  
  renderer.domElement.addEventListener('mousedown', e => {
    if(document.pointerLockElement !== renderer.domElement) return;
    mouseButtons[e.button] = true;
  });
  
  renderer.domElement.addEventListener('mouseup', e => {
    mouseButtons[e.button] = false;
  });
  
  setInterval(() => {
    if(document.pointerLockElement !== renderer.domElement) return;
    
    if(mouseButtons[0]) breakBlockAtVoxel();
    if(mouseButtons[2]) placeBlockAtVoxel();
  }, 250);
  
  renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
  
  renderer.domElement.addEventListener('wheel', e => {
    e.preventDefault();
    
    if(e.deltaY < 0){
      selectedSlot = (selectedSlot - 1 + HOTBAR_SIZE) % HOTBAR_SIZE;
    } else {
      selectedSlot = (selectedSlot + 1) % HOTBAR_SIZE;
    }
    
    updateInventoryUI();
  });
}

function onMouseMove(e){
  player.yaw -= e.movementX * settings.mouseSensitivity;
  player.pitch -= e.movementY * settings.mouseSensitivity;
  player.pitch = Math.max(-Math.PI/2 + 0.01, Math.min(Math.PI/2 - 0.01, player.pitch));
}

// DOM Events
document.getElementById('createLobby').addEventListener('click', () => {
  playerName = document.getElementById('playerName').value.trim() || 'Player';
  connectToServer();
  
  setTimeout(() => {
    if(ws && ws.readyState === 1){
      ws.send(JSON.stringify({
        type: 'create_lobby',
        name: playerName
      }));
    }
  }, 100);
});

document.getElementById('joinLobby').addEventListener('click', () => {
  playerName = document.getElementById('playerName').value.trim() || 'Player';
  const joinId = document.getElementById('joinLobbyId').value.trim();
  
  if(!joinId){
    showStatus('Bitte Lobby-ID eingeben!', 2000);
    return;
  }
  
  connectToServer();
  
  setTimeout(() => {
    if(ws && ws.readyState === 1){
      ws.send(JSON.stringify({
        type: 'join_lobby',
        lobbyId: joinId,
        name: playerName
      }));
    }
  }, 100);
});

document.getElementById('readyButton').addEventListener('click', () => {
  const btn = document.getElementById('readyButton');
  const isReady = btn.textContent === 'Bereit';
  
  if(ws && ws.readyState === 1){
    ws.send(JSON.stringify({
      type: 'player_ready',
      ready: isReady
    }));
  }
  
  btn.textContent = isReady ? 'Nicht Bereit' : 'Bereit';
  btn.classList.toggle('ready');
});

document.getElementById('startButton').addEventListener('click', () => {
  const size = parseInt(document.getElementById('worldSize').value) || 32;
  const seed = document.getElementById('worldSeed').value || String(Date.now());
  
  if(ws && ws.readyState === 1){
    ws.send(JSON.stringify({
      type: 'start_game',
      size: size,
      seed: seed
    }));
  }
});

document.getElementById('closeInventory').addEventListener('click', () => {
  closeInventory();
});

document.getElementById('shadows').addEventListener('change', e => {
  settings.shadows = e.target.checked;
  if(renderer) renderer.shadowMap.enabled = settings.shadows;
});

document.getElementById('particles').addEventListener('change', e => {
  settings.particles = e.target.checked;
});

document.getElementById('fog').addEventListener('change', e => {
  settings.fog = e.target.checked;
  if(scene){
    if(settings.fog){
      scene.fog = new THREE.Fog(0x87ceeb, 1, settings.renderDistance * 1.2);
    } else {
      scene.fog = null;
    }
  }
});

document.getElementById('renderDist').addEventListener('input', e => {
  settings.renderDistance = parseInt(e.target.value);
  document.getElementById('renderDistVal').textContent = settings.renderDistance;
  
  if(camera){
    camera.far = settings.renderDistance * 1.5;
    camera.updateProjectionMatrix();
  }
  
  if(scene && scene.fog){
    scene.fog.far = settings.renderDistance * 1.2;
  }
});

document.getElementById('mouseSens').addEventListener('input', e => {
  const sens = parseInt(e.target.value);
  settings.mouseSensitivity = sens * 0.0004;
  document.getElementById('mouseSensVal').textContent = sens;
});

showStatus('Bereit zum Spielen!', 2500);

console.log('%cMini-Minecraft v4.0 - Multiplayer Edition', 'font-size:20px;color:#3b82f6;font-weight:bold');
console.log('%cMax 4 Spieler - WebSocket Server erforderlich', 'color:#10b981');