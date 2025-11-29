import React, { useState, useEffect } from "react";
import axios from "axios";
import io from "socket.io-client";
import { Zap } from "lucide-react";
import "./App.css";

// Initial connection
const BACKEND_URL = "https://stem-project-pti0.onrender.com";
const socket = io(BACKEND_URL, { autoConnect: false, transports: ["websocket"] });

export default function App() {
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [isLogin, setIsLogin] = useState(true);
  const [formData, setFormData] = useState({ email: "", password: "", username: "", ecosystem: "School A" });
  const [authError, setAuthError] = useState(""); // New state for showing errors
  
  // Game Configuration States
  const [selectedSubject, setSelectedSubject] = useState("STEM");
  const [gameMode, setGameMode] = useState("ranked"); // 'ranked' or 'private'
  const [privateCode, setPrivateCode] = useState(""); // Input for joining
  const [createdCode, setCreatedCode] = useState(null); // Code for hosting
  
  // Gameplay States
  const [gameState, setGameState] = useState("dashboard"); // dashboard, searching, game, result
  const [activeRoomId, setActiveRoomId] = useState(null);
  const [currentQ, setCurrentQ] = useState(null);
  const [scores, setScores] = useState({});
  const [gameResult, setGameResult] = useState(null);

  // --- 1. AUTHENTICATION ---
  const handleAuth = async () => {
    setAuthError(""); // Clear previous errors

    // Strict Email Validation Regex
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    
    if (!emailRegex.test(formData.email)) {
        setAuthError("Please enter a valid email format");
        return;
    }

    const endpoint = isLogin ? "/api/login" : "/api/signup";
    try {
      const res = await axios.post(`${BACKEND_URL}${endpoint}`, formData);
      if (res.data.status === "ok") {
        setUser(res.data.user);
        setToken(true);
        socket.connect();
      } else {
        setAuthError(res.data.error); // Display server error (e.g., Username taken)
      }
    } catch (err) { setAuthError("Server Connection Failed"); }
  };

  // --- 2. SOCKET LISTENERS ---
  useEffect(() => {
    socket.on("match_found", ({ roomId }) => { 
        setActiveRoomId(roomId); 
        setGameState("game"); 
        setCreatedCode(null); 
    });

    socket.on("private_room_created", (code) => setCreatedCode(code));
    
    socket.on("next_question", (q) => setCurrentQ(q));
    
    socket.on("update_scores", (s) => setScores(s));
    
    socket.on("game_over", (data) => { 
        setGameResult(data); 
        setGameState("result"); 
    });
    
    socket.on("error", (msg) => alert(msg));
    
    return () => socket.off();
  }, []);

  // --- 3. GAME ACTIONS ---
  const startRanked = () => {
    setGameState("searching");
    socket.emit("join_matchmaking", {
      userId: user._id,
      rank: user.rank,
      ecosystem: user.ecosystem,
      subject: selectedSubject,
    });
  };

  const createPrivate = () => {
    socket.emit("create_private_room", { userId: user._id, subject: selectedSubject });
  };

  const joinPrivate = () => {
    if(!privateCode) return alert("Enter code");
    socket.emit("join_private_room", { userId: user._id, roomId: privateCode });
  };

  const submitAnswer = (ans) => {
    const isCorrect = ans === currentQ.ans;
    // Send answer with the active Room ID
    socket.emit('submit_answer', { roomId: activeRoomId, isCorrect });
  };

  // --- 4. RENDERERS ---

  // LOGIN SCREEN
  if (!token) return (
     <div className="min-h-screen bg-gray-900 flex items-center justify-center p-4 font-sans">
        <div className="bg-gray-800 p-8 rounded-xl w-full max-w-md text-white shadow-lg border border-gray-700">
           <h1 className="text-3xl font-bold mb-6 text-center text-blue-400">STEM ARENA</h1>
           <div className="flex gap-4 mb-6 justify-center bg-gray-700 p-1 rounded-lg">
             <button onClick={()=>{setIsLogin(true); setAuthError("")}} className={`flex-1 py-2 rounded ${isLogin ? "bg-gray-600 text-white" : "text-gray-400"}`}>Login</button>
             <button onClick={()=>{setIsLogin(false); setAuthError("")}} className={`flex-1 py-2 rounded ${!isLogin ? "bg-gray-600 text-white" : "text-gray-400"}`}>Signup</button>
           </div>
           
           <input className="w-full bg-gray-900 border border-gray-600 p-3 rounded mb-3 text-white" placeholder="Email" onChange={e=>setFormData({...formData, email: e.target.value})} />
           <input className="w-full bg-gray-900 border border-gray-600 p-3 rounded mb-3 text-white" type="password" placeholder="Password" onChange={e=>setFormData({...formData, password: e.target.value})} />
           
           {!isLogin && (
             <>
             <input className="w-full bg-gray-900 border border-gray-600 p-3 rounded mb-3 text-white" placeholder="Username" onChange={e=>setFormData({...formData, username: e.target.value})} />
             <select className="w-full bg-gray-900 border border-gray-600 p-3 rounded mb-3 text-white" onChange={e=>setFormData({...formData, ecosystem: e.target.value})}>
                <option value="School A">School A</option>
                <option value="School B">School B</option>
             </select>
             </>
           )}

           {authError && (
             <div className="bg-red-500/20 border border-red-500 text-red-300 p-2 rounded mb-3 text-center text-sm">
               {authError}
             </div>
           )}

           <button onClick={handleAuth} className="w-full bg-blue-600 hover:bg-blue-500 p-3 rounded font-bold transition mt-2">Initialize</button>
        </div>
     </div>
  );

  // DASHBOARD
  if (gameState === "dashboard") return (
    <div className="min-h-screen bg-gray-900 text-white p-6">
      <div className="max-w-3xl mx-auto">
        <header className="flex justify-between items-center mb-8 border-b border-gray-700 pb-4">
          <h1 className="text-2xl font-bold text-blue-400">Cmdr. {user.username}</h1>
          <div className="text-sm bg-gray-800 px-3 py-1 rounded border border-gray-600">
            Rank: <span className="text-yellow-400 font-bold">{user.rank}</span> | {user.ecosystem}
          </div>
        </header>

        {/* SUBJECT SELECTION */}
        <h3 className="text-gray-400 mb-2 text-sm uppercase tracking-wide">Select Module</h3>
        <div className="flex gap-4 mb-8">
            {["STEM", "Computer Science"].map(sub => (
                <button key={sub} onClick={() => setSelectedSubject(sub)}
                    className={`flex-1 py-4 rounded-xl border-2 font-bold text-lg transition ${selectedSubject === sub ? "border-blue-500 bg-blue-500/20 text-blue-400" : "border-gray-700 bg-gray-800 text-gray-500"}`}>
                    {sub}
                </button>
            ))}
        </div>

        {/* MODE TABS */}
        <div className="flex justify-center gap-2 mb-6 bg-gray-800 p-1 rounded-lg self-center w-max mx-auto">
            <button onClick={() => setGameMode('ranked')} className={`px-6 py-2 rounded ${gameMode==='ranked' ? 'bg-gray-600 text-white' : 'text-gray-400'}`}>Ranked Match</button>
            <button onClick={() => setGameMode('private')} className={`px-6 py-2 rounded ${gameMode==='private' ? 'bg-gray-600 text-white' : 'text-gray-400'}`}>Private Duel</button>
        </div>

        {gameMode === 'ranked' ? (
            <button onClick={startRanked} className="w-full bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 py-6 rounded-2xl text-2xl font-bold shadow-lg transition transform hover:scale-[1.01]">
              ⚔️ FIND MATCH
            </button>
        ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-gray-800 p-6 rounded-xl text-center border border-gray-700">
                    <h3 className="text-lg font-bold mb-4 text-purple-400">Host Game</h3>
                    <button onClick={createPrivate} className="bg-purple-600 hover:bg-purple-500 text-white px-6 py-2 rounded mb-4 w-full">Generate Code</button>
                    {createdCode && <div className="text-4xl font-mono bg-black p-4 rounded text-yellow-400 tracking-widest border border-yellow-400/30">{createdCode}</div>}
                    {createdCode && <p className="mt-2 text-sm text-gray-400 animate-pulse">Waiting for opponent...</p>}
                </div>
                <div className="bg-gray-800 p-6 rounded-xl text-center border border-gray-700">
                    <h3 className="text-lg font-bold mb-4 text-green-400">Join Game</h3>
                    <input className="bg-gray-900 border border-gray-600 w-full p-3 rounded mb-4 text-center font-mono text-xl text-white uppercase" placeholder="ENTER CODE" onChange={e => setPrivateCode(e.target.value)} />
                    <button onClick={joinPrivate} className="bg-green-600 hover:bg-green-500 text-white px-6 py-2 rounded w-full">Join Room</button>
                </div>
            </div>
        )}
      </div>
    </div>
  );

  // SEARCHING SCREEN
  if (gameState === "searching") return ( 
    <div className="min-h-screen bg-gray-900 text-white flex flex-col items-center justify-center">
        <div className="animate-spin text-blue-500 mb-6"><Zap size={48} /></div>
        <div className="text-2xl font-bold">Scanning Ecosystem...</div>
        <p className="text-gray-500 mt-2">Looking for {selectedSubject} opponents in {user.ecosystem}</p>
    </div>
  );

  // GAME SCREEN
  if (gameState === "game" && currentQ) return (
    <div className="min-h-screen bg-gray-900 text-white p-4 flex flex-col items-center justify-center">
       <div className="w-full max-w-2xl mb-8 flex justify-between text-xl font-bold text-gray-400">
          <span>Me: {scores[socket.id] || 0}</span>
          <span>Opponent</span>
       </div>
       
       <div className="w-full max-w-2xl bg-gray-800 p-8 rounded-2xl border-t-4 border-blue-500 shadow-2xl mb-8">
         <h2 className="text-3xl text-center font-medium">{currentQ.q}</h2>
       </div>

       <div className="grid grid-cols-2 gap-4 w-full max-w-2xl">
         {currentQ.options.map(opt => (
           <button key={opt} onClick={() => submitAnswer(opt)} className="bg-gray-700 hover:bg-blue-600 p-6 rounded-xl text-xl font-semibold transition border border-gray-600 hover:border-blue-400">
             {opt}
           </button>
         ))}
       </div>
    </div>
  );

  // RESULT SCREEN
  if (gameState === "result") return (
     <div className="min-h-screen bg-gray-900 text-white flex flex-col items-center justify-center">
        <h1 className={`text-6xl font-bold mb-6 ${gameResult.winnerId === user._id ? "text-green-500" : "text-red-500"}`}>
            {gameResult.winnerId === user._id ? "VICTORY" : "DEFEAT"}
        </h1>
        <div className="text-xl text-gray-400 mb-8">
             {gameResult.winnerId === user._id ? "+20 Rank Points" : "-10 Rank Points"}
        </div>
        <button onClick={() => setGameState('dashboard')} className="bg-white text-black px-8 py-3 rounded-full font-bold hover:bg-gray-200 transition">Return to Base</button>
     </div>
  );
}