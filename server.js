const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors({
  origin: process.env.NODE_ENV === 'production'
    ? ['https://flash-flow-cyan.vercel.app', 'http://localhost:3000']
    : ['http://localhost:3000', 'http://localhost:3001'],
  credentials: true
}));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.NODE_ENV === 'production'
      ? ['https://flash-flow-cyan.vercel.app', 'http://localhost:3000']
      : ['http://localhost:3000', 'http://localhost:3001'],
    credentials: true,
    methods: ['GET', 'POST']
  },
  transports: ['websocket', 'polling']
});

const PORT = process.env.PORT || 3001;

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Socket.IO server is running' });
});

// Store connected users
const connectedUsers = new Map();

io.on('connection', (socket) => {
  console.log('New client connected:', socket.id);

  // Send immediate acknowledgment
  socket.emit('connected', { id: socket.id, message: 'Connected to server' });

  // Handle user authentication
  socket.on('user-authenticated', (userId) => {
    if (userId) {
      connectedUsers.set(userId, socket.id);
      socket.userId = userId;
      console.log(`👤 User ${userId} connected`);
      socket.emit('authenticated', { success: true });
    }
  });

  // Handle chat message - FORWARD to Next.js API
  socket.on('send-message', async (data) => {
    console.log('Message received:', data.message?.substring(0, 30));
    
    try {
      const { message, userId, token } = data;
      
      if (!message) {
        socket.emit('error', { message: 'Message is required' });
        return;
      }

      // Forward to your Next.js API (hosted on Vercel)
      const apiUrl = process.env.NODE_ENV === 'production'
        ? 'https://flash-flow-cyan.vercel.app/api/chat'
        : 'http://localhost:3000/api/chat';
      
      const headers = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Cookie'] = `authToken=${token}`;
      }

      console.log(' Forwarding to API:', apiUrl);
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({ message, userId }),
      });

      if (!response.ok) {
        throw new Error(`API error: ${response.status}`);
      }

      const apiResponse = await response.json();
      console.log(' API response received, sending to client');

      // Send response back to the client
      socket.emit('receive-message', {
        id: Date.now().toString(),
        role: 'assistant',
        content: apiResponse.response,
        timestamp: Date.now(),
        products: apiResponse.data?.products || [],
      });

    } catch (error) {
      console.error(' Error:', error);
      socket.emit('error', { message: 'Failed to process message' });
    }
  });

  // Handle typing indicator
  socket.on('typing', (isTyping) => {
    socket.broadcast.emit('user-typing', { userId: socket.userId, isTyping });
  });

  // Handle disconnect
  socket.on('disconnect', (reason) => {
    console.log(` Client ${socket.id} disconnected:`, reason);
    if (socket.userId) {
      connectedUsers.delete(socket.userId);
    }
  });
});

server.listen(PORT, () => {
  console.log(` Socket.IO server running on port ${PORT}`);
  console.log(` Environment: ${process.env.NODE_ENV || 'development'}`);
});