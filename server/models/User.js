const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  ecosystem: { type: String, required: true }, // e.g., "School A"
  rank: { type: Number, default: 1000 }, // ELO Rating
  wins: { type: Number, default: 0 },
  matchesPlayed: { type: Number, default: 0 }
});

module.exports = mongoose.model('User', UserSchema);