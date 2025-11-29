require('dotenv').config();
const express = require('express');
const http = require('http');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const { Server } = require("socket.io");
const User = require('./models/User');

const app = express();
app.use(cors());
app.use(express.json());

// --- DATABASE ---
const MONGO_URI = process.env.MONGO_URI;
mongoose.connect(MONGO_URI)
  .then(() => console.log("✅ MongoDB Connected"))
  .catch(err => console.log("❌ DB Error:", err));

// --- AUTH ROUTES ---
app.post('/api/signup', async (req, res) => {
  try {
    const { username, email, password, ecosystem } = req.body;
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({ username, email, password: hashedPassword, ecosystem });
    res.json({ status: 'ok', user });
  } catch (err) {
    // Handle Duplicate Errors (Code 11000)
    if (err.code === 11000) {
      if (err.keyPattern.username) {
        return res.json({ status: 'error', error: 'Username already taken' });
      }
      if (err.keyPattern.email) {
        return res.json({ status: 'error', error: 'Email already exists' });
      }
    }
    res.json({ status: 'error', error: 'Registration failed' });
  }
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email });
  if (!user) return res.json({ status: 'error', error: 'User not found' });
  if (await bcrypt.compare(password, user.password)) return res.json({ status: 'ok', user });
  return res.json({ status: 'error', error: 'Invalid Password' });
});

// --- SOCKET SERVER ---
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

let matchmakingQueue = [];
let rooms = {};

const QUESTIONS = {
  "STEM": [
    { q: "Speed of light?", options: ["3x10^8", "3x10^6", "300", "Zero"], ans: "3x10^8" },
    { q: "Ohm is unit of?", options: ["Current", "Resistance", "Voltage", "Power"], ans: "Resistance" },
    { q: "Value of Pi?", options: ["3.14", "2.14", "4.14", "3.41"], ans: "3.14" }
  ],
  "Computer Science": [
    { q: "Binary for 2?", options: ["01", "10", "11", "100"], ans: "10" },
    { q: "Brain of Computer?", options: ["CPU", "RAM", "GPU", "HDD"], ans: "CPU" },
    { q: "HTML stands for?", options: ["HyperText Markup", "HomeTool Markup", "HyperLinks Text", "None"], ans: "HyperText Markup" }
  ]
};

io.on('connection', (socket) => {
  console.log(`User Connected: ${socket.id}`);

  // 1. RANDOM MATCHMAKING
  socket.on('join_matchmaking', ({ userId, rank, ecosystem, subject }) => {
    // Prevent duplicates
    matchmakingQueue = matchmakingQueue.filter(p => p.socketId !== socket.id);
    
    matchmakingQueue.push({ socketId: socket.id, userId, rank, ecosystem, subject });

    // Match Logic: Same Subject + Same School + Rank gap <= 200
    const opponentIndex = matchmakingQueue.findIndex(p => 
      p.socketId !== socket.id && 
      p.subject === subject && 
      p.ecosystem === ecosystem && 
      Math.abs(p.rank - rank) <= 200
    );

    if (opponentIndex !== -1) {
      const p1 = matchmakingQueue.find(p => p.socketId === socket.id);
      const p2 = matchmakingQueue[opponentIndex];
      // Remove both from queue
      matchmakingQueue = matchmakingQueue.filter(p => p.socketId !== p1.socketId && p.socketId !== p2.socketId);
      createGameRoom(p1, p2, subject);
    }
  });

  // 2. PRIVATE ROOMS
  socket.on('create_private_room', ({ userId, subject }) => {
    const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
    socket.join(roomId);
    rooms[roomId] = {
      p1: userId,
      sockets: [socket.id],
      scores: { [socket.id]: 0 },
      subject: subject,
      isPrivate: true,
      answersInCurrentRound: 0,
      qIndex: 0
    };
    socket.emit('private_room_created', roomId);
  });

  socket.on('join_private_room', ({ userId, roomId }) => {
    const room = rooms[roomId];
    if (room && room.sockets.length === 1) {
      room.p2 = userId;
      room.sockets.push(socket.id);
      room.scores[socket.id] = 0;
      socket.join(roomId);
      
      createGameRoom(
        { socketId: room.sockets[0], userId: room.p1 }, 
        { socketId: socket.id, userId: userId }, 
        room.subject, 
        roomId 
      );
    } else {
      socket.emit('error', 'Room invalid or full');
    }
  });

  // 3. GAME LOOP
  const createGameRoom = (p1, p2, subject, existingRoomId = null) => {
    const roomId = existingRoomId || `room_${Date.now()}`;
    const s1 = io.sockets.sockets.get(p1.socketId);
    const s2 = io.sockets.sockets.get(p2.socketId);

    if (s1) s1.join(roomId);
    if (s2) s2.join(roomId);

    if (!rooms[roomId]) {
       rooms[roomId] = { 
         scores: { [p1.socketId]: 0, [p2.socketId]: 0 }, 
         qIndex: 0, 
         answersInCurrentRound: 0 
       };
    }
    rooms[roomId].p1 = p1.userId;
    rooms[roomId].p2 = p2.userId;
    rooms[roomId].sockets = [p1.socketId, p2.socketId];
    rooms[roomId].subject = subject;

    io.to(roomId).emit('match_found', { roomId });
    
    // Safety check for subject
    const safeSubject = QUESTIONS[subject] ? subject : "STEM";
    
    setTimeout(() => {
        io.to(roomId).emit('next_question', QUESTIONS[safeSubject][0]);
    }, 1000);
  };

  socket.on('submit_answer', async ({ roomId, isCorrect }) => {
    const room = rooms[roomId];
    if (!room) return;

    if (isCorrect) room.scores[socket.id] += 10;
    io.to(roomId).emit('update_scores', room.scores);

    room.answersInCurrentRound++;
    
    // Barrier: Wait for both players
    if (room.answersInCurrentRound >= 2) {
        room.answersInCurrentRound = 0;
        room.qIndex++;
        const safeSubject = QUESTIONS[room.subject] ? room.subject : "STEM";
        const qs = QUESTIONS[safeSubject];
        
        if (room.qIndex >= qs.length) {
            await finishGame(roomId);
        } else {
            io.to(roomId).emit('next_question', qs[room.qIndex]);
        }
    }
  });

  const finishGame = async (roomId) => {
    const room = rooms[roomId];
    if (!room) return;
    
    const p1S = room.sockets[0];
    const p2S = room.sockets[1];
    let winnerId = null;
    
    const s1 = room.scores[p1S] || 0;
    const s2 = room.scores[p2S] || 0;

    if (s1 > s2) winnerId = room.p1;
    else if (s2 > s1) winnerId = room.p2;

    io.to(roomId).emit('game_over', { scores: room.scores, winnerId });

    if (winnerId && !room.isPrivate) { 
        const loserId = winnerId === room.p1 ? room.p2 : room.p1;
        try {
            await User.findByIdAndUpdate(winnerId, { $inc: { rank: 20, wins: 1 } });
            await User.findByIdAndUpdate(loserId, { $inc: { rank: -10 } });
        } catch(e) { console.log("DB Error", e); }
    }
    delete rooms[roomId];
  };

  socket.on('disconnect', () => {
    matchmakingQueue = matchmakingQueue.filter(p => p.socketId !== socket.id);
  });
});

server.listen(3001, () => console.log("🚀 Server 3001 Ready"));