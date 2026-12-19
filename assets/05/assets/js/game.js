/* ================================================
   OVERFLOWING PALETTE — Jazz Club Edition
   Game Logic
   ================================================ */

// ================================================
// LEVEL CONFIGURATION
// ================================================

const levels = [
    { id: 1, gridSize: 4, maxMoves: 7,  name: "Speakeasy Prelude" },
    { id: 2, gridSize: 5, maxMoves: 9,  name: "Cotton Club Cadence" },
    { id: 3, gridSize: 6, maxMoves: 11, name: "Bebop Revolution" },
    { id: 4, gridSize: 7, maxMoves: 13, name: "Cool Jazz Interlude" },
    { id: 5, gridSize: 8, maxMoves: 15, name: "Fusion Jam Session" },
    {
        id: 6,
        name: "Triple Rhythm",
        maxMoves: 12,
        multiGrid: true,
        grids: [
            { gridSize: 3, id: 'A' },
            { gridSize: 3, id: 'B' },
            { gridSize: 3, id: 'C' }
        ],
        winCondition: 'twoMatching' // Au moins deux grilles de la couleur cible
    },
    {
        id: 7,
        name: "Harmony & Discord",
        maxMoves: 15,
        multiGrid: true,
        grids: [
            { gridSize: 4, id: 'A' },
            { gridSize: 3, id: 'B' },
            { gridSize: 3, id: 'C' }
        ],
        winCondition: 'allMatching' // Toutes les grilles de la couleur cible
    }
];


// ================================================
// COLOR PALETTES (one per level)
// ================================================

const PALETTES = [
    // 1 - Speakeasy Prelude
    [
        { name: 'Midnight Blue', value: '#1B3B6F' },
        { name: 'Amber Glow',    value: '#D9A441' },
        { name: 'Skywash',       value: '#7FB3D5' },
        { name: 'Mahogany',      value: '#8B5E3C' },
        { name: 'Deep Teal',     value: '#2A6F8F' }
    ],
    // 2 - Cotton Club Cadence
    [
        { name: 'Burgundy', value: '#7B1E1E' },
        { name: 'Cognac',   value: '#F0A23B' },
        { name: 'Terra',    value: '#D9644A' },
        { name: 'Indigo',   value: '#3B3B98' },
        { name: 'Cream',    value: '#F2E9D9' }
    ],
    // 3 - Bebop Revolution
    [
        { name: 'Crimson',  value: '#E63946' },
        { name: 'Sunburst', value: '#F4D35E' },
        { name: 'Teal Beat',value: '#2A9D8F' },
        { name: 'Coal',     value: '#264653' },
        { name: 'Ivory',    value: '#F6F7FB' }
    ],
    // 4 - Cool Jazz Interlude
    [
        { name: 'Seafoam',  value: '#2B7A78' },
        { name: 'Slate',    value: '#5E8CA8' },
        { name: 'Sage',     value: '#A7C5BD' },
        { name: 'Frost',    value: '#E8EAE6' },
        { name: 'Espresso', value: '#3C2F2F' }
    ],
    // 5 - Fusion Jam Session (couleurs bien différenciées)
    [
        { name: 'Coral',  value: '#FF6B6B' },
        { name: 'Aqua',   value: '#4ECDC4' },
        { name: 'Violet', value: '#7C3AED' },
        { name: 'Lime',   value: '#A3E635' },
        { name: 'Steel',  value: '#2F4858' }
    ],
    // 6 - Triple Rhythm
    [
        { name: 'Walnut', value: '#6B4226' },
        { name: 'Rust',   value: '#C84B31' },
        { name: 'Gold',   value: '#F2D572' },
        { name: 'Sea',    value: '#2F6F6F' },
        { name: 'Fog',    value: '#D9D9D9' }
    ],
    // 7 - Harmony & Discord
    [
        { name: 'Royal',     value: '#0B3D91' },
        { name: 'Plum',      value: '#8D3B72' },
        { name: 'Gold Leaf', value: '#FFC857' },
        { name: 'Mint',      value: '#3AA8A8' },
        { name: 'Pearl',     value: '#F2F2F2' }
    ]
];

function getPaletteForLevel(levelId) {
    const idx = Math.max(0, Math.min(PALETTES.length - 1, (levelId || 1) - 1));
    return PALETTES[idx];
}

let colors = getPaletteForLevel(1);


// ================================================
// CONSTANTS
// ================================================

const pentatonicScale  = [261.63, 293.66, 329.63, 392.00, 440.00, 523.25];
const COMBO_THRESHOLD  = 4;
const NOTE_SYMBOLS     = ['♪', '♫', '♬', '♩', '𝅘𝅥𝅮'];

const jazzFacts = [
    "Le jazz est né à La Nouvelle-Orléans au début du 20e siècle, un melting-pot de cultures musicales.",
    "L'improvisation est l'âme du jazz, où les musiciens créent des solos uniques à chaque performance.",
    "Le saxophone, bien qu'emblématique du jazz, n'était pas un instrument de premier plan à ses débuts.",
    "Miles Davis a révolutionné le jazz à plusieurs reprises, du bebop au cool jazz et au jazz fusion.",
    "Le 'scat' est un style de chant jazz où des syllabes sans signification sont utilisées pour imiter un instrument."
];


// ================================================
// GAME STATE
// ================================================

let gameState        = {};
let audioContext;
let unlockedLevel    = 1;
let lastClickPos      = { x: 0, y: 0 };
let effectPlayedThisTurn = false;


// ================================================
// AUDIO
// ================================================

function initAudio() {
    if (audioContext) return;
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
}

function playSound(freq, duration = 0.3, volume = 0.2) {
    if (!audioContext) return;
    const osc  = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, audioContext.currentTime);
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioContext.currentTime + duration);
    osc.start();
    osc.stop(audioContext.currentTime + duration);
}

function playVictorySound() {
    if (!audioContext) return;
    playSound(pentatonicScale[0], 0.2, 0.3);
    setTimeout(() => playSound(pentatonicScale[2], 0.2, 0.3), 100);
    setTimeout(() => playSound(pentatonicScale[4], 0.4, 0.4), 200);
}

function playDefeatSound() {
    if (!audioContext) return;
    playSound(110, 0.5, 0.2);
}

function playComboSound() {
    if (!audioContext) return;
    playSound(261.63, 0.4, 0.2);
    playSound(329.63, 0.4, 0.15);
    playSound(392.00, 0.4, 0.15);
    playSound(493.88, 0.4, 0.1);
}

// Button sound (turn.mp4 with mp3 fallback)
const turnAudio = new Audio();
turnAudio.preload = 'auto';
let _turnTriedFallback = false;
function _setTurnSrc(src) { try { turnAudio.src = src; } catch (e) {} }
_setTurnSrc('sound/turn.mp4');
turnAudio.addEventListener('error', () => {
    if (!_turnTriedFallback) { _turnTriedFallback = true; _setTurnSrc('sound/turn.mp3'); }
});
function playTurnSound() {
    try { turnAudio.currentTime = 0; const p = turnAudio.play(); if (p && p.catch) p.catch(() => {}); } catch (e) {}
}


// ================================================
// PROGRESS
// ================================================

function loadProgress() {
    const savedLevel = localStorage.getItem('jazzPaletteUnlockedLevel');
    unlockedLevel = savedLevel ? parseInt(savedLevel, 10) : 1;
}

function saveProgress() {
    unlockedLevel = Math.max(unlockedLevel, gameState.level.id + 1);
    localStorage.setItem('jazzPaletteUnlockedLevel', unlockedLevel);
}

function resetProgress() {
    localStorage.removeItem('jazzPaletteUnlockedLevel');
    unlockedLevel = 1;
    location.reload();
}


// ================================================
// GAME LOGIC
// ================================================

function resetGameState() {
    gameState = {
        level: null, grid: [], selectedColor: null,
        movesLeft: 0, targetColor: 0, movesUsed: 0,
        isAnimating: false, history: []
    };
}

function startGame(levelId) {
    resetGameState();
    gameState.level = levels.find(l => l.id === levelId);
    colors = getPaletteForLevel(levelId);

    if (gameState.level.multiGrid) {
        gameState.grids = {};
        gameState.level.grids.forEach(gridConfig => {
            gameState.grids[gridConfig.id] = Array.from({ length: gridConfig.gridSize }, () =>
                Array.from({ length: gridConfig.gridSize }, () => Math.floor(Math.random() * colors.length))
            );
        });
        gameState.targetColor = Math.floor(Math.random() * colors.length);
        gameState.movesLeft   = gameState.level.maxMoves;
    } else {
        const { gridSize, maxMoves } = gameState.level;
        gameState.targetColor = Math.floor(Math.random() * colors.length);
        gameState.movesLeft   = maxMoves;
        do {
            gameState.grid = Array.from({ length: gridSize }, () =>
                Array.from({ length: gridSize }, () => Math.floor(Math.random() * colors.length))
            );
        } while (checkWinCondition());
    }
    renderGameUI();
}

function selectColor(colorIndex) {
    if (gameState.isAnimating) return;
    gameState.selectedColor = colorIndex;
    playSound(659.25, 0.2, 0.3);
    updatePaletteUI();
}

function applyColor(startX, startY) {
    if (gameState.selectedColor === null || gameState.movesLeft <= 0 || gameState.isAnimating) return;
    const initialColor = gameState.grid[startY][startX];
    const newColor     = gameState.selectedColor;
    if (initialColor === newColor) return;
    gameState.history.push({
        grid: JSON.parse(JSON.stringify(gameState.grid)),
        movesLeft: gameState.movesLeft,
        movesUsed: gameState.movesUsed
    });
    if (!effectPlayedThisTurn) {
        effectPlayedThisTurn = true;
        spawnNoteParticles(lastClickPos.x, lastClickPos.y, colors[newColor].value);
    }
    gameState.isAnimating = true;
    floodFill(startX, startY, initialColor, newColor);
    gameState.movesLeft--;
    gameState.movesUsed++;
}

function applyColorMultiGrid(gridId, startX, startY) {
    if (gameState.selectedColor === null || gameState.movesLeft <= 0 || gameState.isAnimating) return;
    const grid         = gameState.grids[gridId];
    const initialColor = grid[startY][startX];
    const newColor     = gameState.selectedColor;
    if (initialColor === newColor) return;
    if (!effectPlayedThisTurn) {
        effectPlayedThisTurn = true;
        spawnNoteParticles(lastClickPos.x, lastClickPos.y, colors[newColor].value);
    }
    gameState.isAnimating = true;
    floodFill(startX, startY, initialColor, newColor, gridId);
    gameState.movesLeft--;
    gameState.movesUsed++;
}

function floodFill(startX, startY, initialColor, newColor, gridId = null) {
    const queue   = [[startX, startY]];
    const visited = new Set([`${startX},${startY}`]);
    let noteIndex = 0;

    const processCell = () => {
        if (queue.length === 0) {
            gameState.isAnimating        = false;
            effectPlayedThisTurn         = false;
            gameState._comboShownThisTurn = false;
            updateInfoPanelUI();

            if (visited.size > COMBO_THRESHOLD && !gameState._comboShownThisTurn) {
                gameState._comboShownThisTurn = true;
                triggerComboEffect(newColor);
            }
            if (checkWinCondition())       playFinalAnimation();
            else if (gameState.movesLeft === 0) showDefeatScreen();
            return;
        }

        const [x, y] = queue.shift();
        const grid   = gridId ? gameState.grids[gridId] : gameState.grid;
        grid[y][x]   = newColor;

        const selector = gridId
            ? `.cell[data-grid-id='${gridId}'][data-x='${x}'][data-y='${y}']`
            : `.cell[data-x='${x}'][data-y='${y}']`;
        const cellEl = document.querySelector(selector);

        if (cellEl) {
            cellEl.style.backgroundColor = colors[newColor].value;
            cellEl.style.setProperty('--cell-color', colors[newColor].value);
            cellEl.classList.add('filling');
            cellEl.addEventListener('animationend', () => cellEl.classList.remove('filling'), { once: true });
            playSound(pentatonicScale[noteIndex % pentatonicScale.length], 0.4, 0.15);
            noteIndex++;
        }

        const gridSize = gridId
            ? gameState.level.grids.find(g => g.id === gridId).gridSize
            : gameState.level.gridSize;

        [[x+1,y],[x-1,y],[x,y+1],[x,y-1]].forEach(([nx, ny]) => {
            const key = `${nx},${ny}`;
            if (nx >= 0 && nx < gridSize && ny >= 0 && ny < gridSize && !visited.has(key) && grid[ny][nx] === initialColor) {
                visited.add(key);
                queue.push([nx, ny]);
            }
        });
        setTimeout(processCell, 20);
    };

    processCell();
}

function triggerComboEffect(colorIndex) {
    playComboSound();
    const gridEl = document.getElementById('grid') || document.querySelector('.multi-grid-container');
    if (!gridEl) return;
    
    const col = colors[colorIndex].value;
    const aura = document.createElement('div');
    aura.className = 'combo-aura';
    aura.style.background = `radial-gradient(ellipse at center, ${col} 0%, transparent 80%)`;
    gridEl.appendChild(aura);
    aura.addEventListener('animationend', () => aura.remove());
}

function checkWinCondition() {
    if (gameState.level.multiGrid) {
        const grids  = Object.values(gameState.grids);
        const target = gameState.targetColor;
        const gridsWithTarget = grids.filter(grid => grid.flat().every(c => c === target));
        if (gameState.level.winCondition === 'twoMatching') return gridsWithTarget.length >= 2;
        if (gameState.level.winCondition === 'allMatching') return gridsWithTarget.length === grids.length;
    }
    return gameState.grid.flat().every(c => c === gameState.targetColor);
}

function playFinalAnimation() {
    let maxDelay = 0;

    if (gameState.level.multiGrid) {
        gameState.level.grids.forEach((gridConfig, index) => {
            const gridCells = document.querySelectorAll(`.cell[data-grid-id='${gridConfig.id}']`);
            const center    = (gridConfig.gridSize - 1) / 2;
            gridCells.forEach(cell => {
                const dist  = Math.sqrt(Math.pow(parseInt(cell.dataset.x) - center, 2) + Math.pow(parseInt(cell.dataset.y) - center, 2));
                const delay = dist * 75 + index * 200;
                maxDelay = Math.max(maxDelay, delay);
                setTimeout(() => {
                    cell.classList.add('final-flourish');
                    if (gameState.level.winCondition === 'twoMatching') {
                        const gridEl = cell.closest('.mini-grid');
                        if (gridEl) gridEl.classList.add('grid-synced');
                    }
                }, delay);
            });
        });
    } else {
        const center = (gameState.level.gridSize - 1) / 2;
        document.querySelectorAll('.cell').forEach(cell => {
            const dist  = Math.sqrt(Math.pow(parseInt(cell.dataset.x) - center, 2) + Math.pow(parseInt(cell.dataset.y) - center, 2));
            const delay = dist * 75;
            maxDelay = Math.max(maxDelay, delay);
            setTimeout(() => cell.classList.add('final-flourish'), delay);
        });
    }

    const objectiveCard = document.getElementById('objective-card');
    if (objectiveCard) setTimeout(() => objectiveCard.classList.add('pulse'), maxDelay);
    setTimeout(showVictoryScreen, maxDelay + 500);
}


// ================================================
// PARTICLES
// ================================================

function spawnNoteParticles(clientX, clientY, color) {
    const count = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < count; i++) {
        const note  = document.createElement('span');
        note.className = 'note-particle';
        note.textContent = NOTE_SYMBOLS[Math.floor(Math.random() * NOTE_SYMBOLS.length)];
        note.style.left  = clientX + 'px';
        note.style.top   = clientY + 'px';
        note.style.color = color || '#FFD700';
        const angle = (Math.PI * 2 * i / count) + (Math.random() - 0.5) * 0.8;
        const dist  = 40 + Math.random() * 60;
        note.style.setProperty('--nx', Math.cos(angle) * dist + 'px');
        note.style.setProperty('--ny', (Math.sin(angle) * dist - 30) + 'px');
        note.style.setProperty('--nr', (Math.random() * 40 - 20) + 'deg');
        note.style.fontSize = (14 + Math.random() * 10) + 'px';
        document.body.appendChild(note);
        note.addEventListener('animationend', () => note.remove());
    }
}


// ================================================
// SCREEN TRANSITIONS
// ================================================

function transitionTo(screenRenderer) {
    const container = document.getElementById('app-container');
    const content   = container.querySelector(':scope > div');
    if (content) {
        content.classList.remove('fade-in');
        content.classList.add('fade-out');
        content.addEventListener('animationend', () => {
            if (content.parentNode) container.innerHTML = '';
            screenRenderer();
        }, { once: true });
    } else {
        screenRenderer();
    }
}


// ================================================
// SCREENS — SPLASH
// ================================================

function showSplashScreen() {
    document.getElementById('app-container').innerHTML = `
        <div class="fade-in text-center p-6 relative w-full h-full flex flex-col justify-center items-center max-w-2xl">
            <div class="art-deco-frame">
                <div class="art-deco-corner corner-tr"></div>
                <div class="art-deco-corner corner-bl"></div>
                <div class="art-deco-corner corner-br"></div>
                <h1 class="font-title text-5xl md:text-7xl text-white mb-2"
                    style="text-shadow: 0 0 40px rgba(255,215,0,0.15), 0 2px 8px rgba(0,0,0,0.8);">
                    Overflowing Palette
                </h1>
                <div style="width:60%;max-width:200px;height:1px;background:linear-gradient(90deg,transparent,rgba(255,215,0,0.4),transparent);margin:0 auto 0.75rem;"></div>
                <p class="text-gray-400 mb-8 tracking-widest uppercase" style="font-size:0.85rem;letter-spacing:0.25em;">Édition Jazz Club</p>
                <div class="flex flex-col sm:flex-row gap-4 justify-center">
                    <button id="start-game-button" class="bg-[#FFD700] text-[#1a1a1d] font-bold py-3 px-8 rounded-full text-lg hover:bg-white transition-colors duration-300 transform hover:scale-105">Jouer</button>
                </div>
            </div>
            <button id="settings-button" class="absolute bottom-6 right-6" title="Paramètres"
                style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,215,0,0.15);color:#d4cfc8;padding:0.6rem;border-radius:8px;cursor:pointer;">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" viewBox="0 0 16 16">
                    <path d="M9.405 1.05c-.413-1.4-2.397-1.4-2.81 0l-.1.34a1.464 1.464 0 0 1-2.105.872l-.31-.17c-1.283-.698-2.686.705-1.987 1.987l.169.311a1.464 1.464 0 0 1 0 2.105l-.17.31c-.698 1.283.705 2.686 1.987 1.987l.311-.169a1.464 1.464 0 0 1 2.105 0l.34.1a1.464 1.464 0 0 1 .872 2.105l-.17.31c-.698 1.283.705 2.686 1.987 1.987l.311-.169a1.464 1.464 0 0 1 2.105 0l.34.1a1.464 1.464 0 0 1 .872 2.105l-.17.31c-.698 1.283.705 2.686 1.987 1.987l.31-.17a1.464 1.464 0 0 1 2.105-.872l.1-.34c.413-1.4 2.397-1.4 2.81 0l.1.34a1.464 1.464 0 0 1 2.105.872l.31.17c1.283.698 2.686-.705 1.987-1.987l-.169-.311a1.464 1.464 0 0 1 0-2.105l.17-.31c.698-1.283-.705-2.686-1.987-1.987l-.311.169a1.464 1.464 0 0 1-2.105 0l-.34-.1a1.464 1.464 0 0 1-.872-2.105l.17-.31c.698-1.283-.705-2.686-1.987-1.987l-.31.17a1.464 1.464 0 0 1-2.105.872l-.1-.34zM8 10.93a2.929 2.929 0 1 1 0-5.858 2.929 2.929 0 0 1 0 5.858z"/>
                </svg>
            </button>
        </div>`;

    document.getElementById('start-game-button').addEventListener('click', () => {
        initAudio(); playSound(pentatonicScale[0], 0.3, 0.3); playTurnSound();
        transitionTo(showLevelSelectScreen);
    });
    document.getElementById('settings-button').addEventListener('click', () => {
        initAudio(); showSettingsModal();
    });
}


// ================================================
// SCREENS — LEVEL SELECT
// ================================================

function showLevelSelectScreen() {
    loadProgress();
    const lockIcon = `<svg class="ml-auto" xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" viewBox="0 0 16 16"><path d="M8 1a2 2 0 0 1 2 2v4H6V3a2 2 0 0 1 2-2zm3 6V3a3 3 0 0 0-6 0v4a2 2 0 0 0-2 2v5a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2z"/></svg>`;
    const levelButtonsHTML = levels.map(level => {
        const isLocked = level.id > unlockedLevel;
        const icon = isLocked ? lockIcon : '';
        return `
        <div class="level-button ${isLocked ? 'locked' : ''}" data-level-id="${level.id}">
            <span class="level-number-bg">${level.id}</span>
            <div class="level-info"><div class="level-name">${level.name}</div></div>
            ${icon}
        </div>`;
    }).join('');

    document.getElementById('app-container').innerHTML = `
        <div class="fade-in p-4 w-full max-w-xl mx-auto">
            <div class="flex items-center justify-between mb-8">
                <button id="back-button" style="background:rgba(255,255,255,0.04);border:1px solid rgba(255,215,0,0.15);color:#d4cfc8;width:44px;height:44px;border-radius:8px;cursor:pointer;display:flex;align-items:center;justify-content:center;">
                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="currentColor" viewBox="0 0 16 16"><path fill-rule="evenodd" d="M15 8a.5.5 0 0 0-.5-.5H2.707l3.147-3.146a.5.5 0 1 0-.708-.708l-4 4a.5.5 0 0 0 0 .708l4 4a.5.5 0 0 0 .708-.708L2.707 8.5H14.5A.5.5 0 0 0 15 8z"/></svg>
                </button>
                <h1 class="font-title text-4xl md:text-5xl text-white flex-grow text-center">Programme</h1>
                <div class="w-12 h-12"></div>
            </div>
            <div class="level-select-container">${levelButtonsHTML}</div>
        </div>`;

    document.getElementById('back-button').addEventListener('click', () => transitionTo(showSplashScreen));
    document.querySelectorAll('.level-button:not(.locked)').forEach(btn => {
        btn.addEventListener('click', e => {
            const levelId = parseInt(e.currentTarget.dataset.levelId);
            playSound(pentatonicScale[2], 0.3, 0.3); playTurnSound();
            transitionTo(() => startGame(levelId));
        });
    });
}


// ================================================
// SCREENS — GAME UI
// ================================================

function renderGameUI() {
    document.getElementById('app-container').innerHTML = `
        <div class="fade-in game-layout">
            <div class="game-stage">
                ${gameState.level.multiGrid
                    ? `<div class="multi-grid-container"></div>`
                    : `<div id="grid" style="grid-template-columns: repeat(${gameState.level.gridSize}, 1fr);"></div>`
                }
                <div id="palette" class="flex justify-center items-center gap-3 md:gap-4 mt-4"></div>
            </div>
            <div class="info-sidebar">
                <div class="sidebar-header">
                    <h2 class="sidebar-title">${gameState.level.name}</h2>
                </div>
                <div id="objective-card" class="info-block">
                    <div class="info-label">Objectif</div>
                    <div id="objective-value" class="info-value"></div>
                    <div id="moves-left" class="info-value info-value-moves"></div>
                </div>
                <div class="info-actions">
                    <button id="back-menu-button" title="Retour au menu">Menu</button>
                    <button id="restart-button" title="Recommencer">Recommencer</button>
                </div>
            </div>
        </div>`;

    // Apply level background
    const appCont = document.getElementById('app-container');
    for (let i = 1; i <= 7; i++) appCont.classList.remove('bg-level-' + i);
    if (gameState.level && gameState.level.id) appCont.classList.add('bg-level-' + gameState.level.id);

    renderGrid();
    renderPalette();
    updateInfoPanelUI();

    setTimeout(() => {
        const backBtn    = document.getElementById('back-menu-button');
        const restartBtn = document.getElementById('restart-button');
        if (backBtn)    backBtn.onclick    = () => transitionTo(showLevelSelectScreen);
        if (restartBtn) restartBtn.onclick = () => { playTurnSound(); transitionTo(() => startGame(gameState.level.id)); };
    }, 0);
}


// ================================================
// RENDER HELPERS
// ================================================

function renderGrid() {
    if (gameState.level.multiGrid) {
        const container = document.querySelector('.multi-grid-container');
        if (!container) return;
        container.innerHTML = '';

        gameState.level.grids.forEach(gridConfig => {
            const gridWrapper = document.createElement('div');
            gridWrapper.className = 'grid-wrapper';

            const gridLabel = document.createElement('div');
            gridLabel.className   = 'grid-label';
            gridLabel.textContent = `Grille ${gridConfig.id}`;
            gridWrapper.appendChild(gridLabel);

            const miniGrid = document.createElement('div');
            miniGrid.className = 'mini-grid';
            miniGrid.style.gridTemplateColumns = `repeat(${gridConfig.gridSize}, 1fr)`;
            miniGrid.dataset.gridId = gridConfig.id;

            gameState.grids[gridConfig.id].forEach((row, y) => {
                row.forEach((colorIndex, x) => {
                    miniGrid.appendChild(createCell(x, y, colorIndex, gridConfig.id));
                });
            });

            gridWrapper.appendChild(miniGrid);
            container.appendChild(gridWrapper);
        });
    } else {
        const gridElement = document.getElementById('grid');
        if (!gridElement) return;
        gridElement.innerHTML = '';
        gameState.grid.forEach((row, y) => {
            row.forEach((colorIndex, x) => {
                gridElement.appendChild(createCell(x, y, colorIndex, null));
            });
        });
    }
}

function createCell(x, y, colorIndex, gridId) {
    const cell  = document.createElement('div');
    cell.className = 'cell';
    cell.dataset.x = x;
    cell.dataset.y = y;
    if (gridId) cell.dataset.gridId = gridId;
    const color = colors[colorIndex].value;
    cell.style.backgroundColor = color;
    cell.style.setProperty('--cell-color', color);

    cell.addEventListener('click', e => {
        lastClickPos = { x: e.clientX, y: e.clientY };
        gridId ? applyColorMultiGrid(gridId, x, y) : applyColor(x, y);
    });
    cell.addEventListener('mouseenter', () => {
        if (gameState.selectedColor !== null) {
            cell.classList.add('preview-glow');
            cell.style.setProperty('--preview-color', colors[gameState.selectedColor].value);
        }
    });
    cell.addEventListener('mouseleave', () => cell.classList.remove('preview-glow'));
    return cell;
}

function renderPalette() {
    const paletteEl = document.getElementById('palette');
    if (!paletteEl) return;
    paletteEl.innerHTML = '';
    colors.forEach((color, index) => {
        const opt = document.createElement('div');
        opt.className = 'color-option';
        opt.style.backgroundColor = color.value;
        opt.style.setProperty('--color-value', color.value);
        opt.addEventListener('click', () => selectColor(index));
        paletteEl.appendChild(opt);
    });
    updatePaletteUI();
}

function updatePaletteUI() {
    document.querySelectorAll('.color-option').forEach((el, i) => {
        el.classList.toggle('selected', i === gameState.selectedColor);
    });
}

function updateInfoPanelUI() {
    const objectiveValue = document.getElementById('objective-value');
    const movesLeftEl    = document.getElementById('moves-left');
    const sidebar         = document.querySelector('.info-sidebar');
    if (!objectiveValue || !movesLeftEl) return;

    const targetColor = colors[gameState.targetColor];
    if (sidebar) sidebar.style.setProperty('--objective-color', targetColor.value);

    objectiveValue.innerHTML = `
        <div style="width:30px;height:30px;border-radius:50%;background:${targetColor.value};flex-shrink:0;box-shadow:0 0 0 2px rgba(255,255,255,0.15),0 0 12px ${targetColor.value}88;"></div>
        <span style="font-size:1.05rem;font-weight:500;">${targetColor.name}</span>`;

    movesLeftEl.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" fill="currentColor" viewBox="0 0 16 16">
            <path d="M9 13c0 1.105-1.12 2-2.5 2S4 14.105 4 13s1.12-2 2.5-2 2.5.895 2.5 2z"/>
            <path fill-rule="evenodd" d="M9 3v10H8V3h1z"/>
            <path d="M8 2.5a.5.5 0 0 1 .5.5v10a.5.5 0 0 1-1 0v-10A.5.5 0 0 1 8 2.5z"/>
        </svg>
        <span>${gameState.movesLeft}</span>`;
}


// ================================================
// MODALS — VICTORY / DEFEAT
// ================================================

function showVictoryScreen() {
    playVictorySound();
    saveProgress();
    const nextLevel  = levels.find(l => l.id === gameState.level.id + 1);
    const buttonText = nextLevel ? 'Prochaine Scène' : 'Retour au Menu';
    showModal('Victoire', `Terminé en ${gameState.movesUsed} coups.`, buttonText, true);
}

function showDefeatScreen() {
    playDefeatSound();
    showModal('Next time', 'Plus de coups disponibles.', 'Réessayer', false);
}

function showModal(title, message, buttonText, isVictory) {
    const factHTML = isVictory
        ? `<p class="text-sm text-gray-400 mt-8 italic max-w-sm">${jazzFacts[Math.floor(Math.random() * jazzFacts.length)]}</p>`
        : '';
    const modal = document.createElement('div');
    modal.className = 'result-modal fade-in fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-center';
    modal.innerHTML = `
        <h2 class="font-title text-5xl md:text-6xl text-[#FFD700] mb-4">${title}</h2>
        <p class="text-gray-200 text-lg mb-8">${message}</p>
        <button id="modal-button" class="bg-[#FFD700] text-[#1a1a1d] font-bold py-3 px-10 rounded-full text-lg hover:bg-white transition-colors duration-300">${buttonText}</button>
        ${factHTML}`;
    document.body.appendChild(modal);
    document.getElementById('modal-button').addEventListener('click', () => {
        const appContainer = document.getElementById('app-container');
        appContainer.classList.remove('victory-bg');
        appContainer.style.background = '';
        playTurnSound();
        modal.remove();
        if (isVictory) {
            const next = levels.find(l => l.id === gameState.level.id + 1);
            transitionTo(next ? () => startGame(next.id) : showLevelSelectScreen);
        } else {
            transitionTo(() => startGame(gameState.level.id));
        }
    });
}


// ================================================
// MODALS — SETTINGS
// ================================================

function showSettingsModal() {
    const modal = document.createElement('div');
    modal.id = 'settings-modal';
    modal.className = 'modal fixed inset-0 z-50 flex items-center justify-center p-4';
    modal.innerHTML = `
        <div class="modal-content fade-in w-full max-w-md p-8 shadow-2xl text-center" style="border-radius:12px;">
            <h2 class="font-title text-3xl text-[#FFD700] mb-6">Paramètres</h2>
            <div class="text-left text-gray-300 mb-6">
                <h3 class="font-bold text-lg mb-2">Mentions Légales</h3>
                <p>Jeu conçu et développé par : <span class="text-white font-semibold">Klement Rrotaj</span>.</p>
                <p>Tous droits réservés © 2024.</p>
            </div>
            <div class="text-left text-gray-300 mb-8">
                <h3 class="font-bold text-lg mb-2">Progression</h3>
                <p class="text-sm mb-3">Ceci effacera toutes les scènes débloquées et réinitialisera le jeu.</p>
                <button id="reset-progress-button" class="w-full bg-red-800/80 text-white font-bold py-2 px-6 rounded-lg hover:bg-red-700 transition-colors duration-300">Réinitialiser la progression</button>
            </div>
            <button id="close-modal-button" class="bg-[#FFD700] text-[#1a1a1d] font-bold py-2 px-6 rounded-full hover:bg-white transition-colors duration-300">Fermer</button>
        </div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', e => { if (e.target === modal) modal.remove(); });
    document.getElementById('close-modal-button').addEventListener('click', () => modal.remove());
    document.getElementById('reset-progress-button').addEventListener('click', () => {
        if (window.confirm('Êtes-vous sûr de vouloir effacer votre progression ? Cette action est irréversible.')) resetProgress();
    });
}


// ================================================
// TUTORIAL MODAL
// ================================================

function showTutorialModal() {
    const overlay = document.createElement('div');
    overlay.className = 'tutorial-overlay';
    overlay.innerHTML = `
        <div class="tutorial-modal">
            <div class="tutorial-content">
                <h2 class="tutorial-title">Bienvenue — Mini tutoriel</h2>
                <div class="tutorial-text">
                    <p>Un court guide pour comprendre le jeu :</p>
                    <ul style="margin-left:1rem;margin-top:0.5rem;">
                        <li><strong>Objectif :</strong> Remplir toute la grille avec la couleur cible.</li>
                        <li><strong>Palette :</strong> Choisis une couleur puis clique sur une cellule (flood-fill).</li>
                        <li><strong>Coups :</strong> Nombre limité d'improvisations — utilise-les avec stratégie.</li>
                        <li><strong>Niveaux 6 & 7 :</strong> Plusieurs grilles à remplir avec la même couleur cible.</li>
                    </ul>
                    <p style="margin-top:0.6rem;">Amuse-toi et débloque des trophées en progressant.</p>
                </div>
                <div style="margin-top:1rem;display:flex;gap:0.5rem;">
                    <button id="tutorial-close-btn" class="tutorial-close">Compris</button>
                    <button id="tutorial-close-noauto" class="tutorial-button-secondary">Ne plus afficher</button>
                </div>
            </div>
            <div class="tutorial-aside">
                <img src="img/tuto.jpg" alt="Tutoriel" class="tutorial-image">
            </div>
        </div>`;
    document.body.appendChild(overlay);
    const close = () => { localStorage.setItem('jazzPaletteTutorialSeen', 'true'); overlay.remove(); };
    document.getElementById('tutorial-close-btn').addEventListener('click', close);
    document.getElementById('tutorial-close-noauto').addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
}


// ================================================
// INIT
// ================================================

window.onload = () => {
    loadProgress();
    showSplashScreen();

    try {
        if (!localStorage.getItem('jazzPaletteTutorialSeen')) {
            setTimeout(() => showTutorialModal(), 500);
        }
    } catch (e) {}

    const tutBtn = document.getElementById('tutorial-button');
    if (tutBtn) tutBtn.addEventListener('click', e => { e.stopPropagation(); showTutorialModal(); });
};
