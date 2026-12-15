
const express= require("express");
const http = require("http");
const cors=require("cors");
const dotenv=require("dotenv");
const bcrypt=require("bcryptjs");
///tokenize
const jwt=require("jsonwebtoken");

const {Server}=require("socket.io");
dotenv.config();
////// check with mongoose connection......
const connectDB=require("./config/db");
const User=require("./models/User");
const Message=require("./models/Message");
const Group=require("./models/Group");
const socketHandler=require("./socket/socketHandler");
const app=express();
const server=http.createServer(app);
app.use(cors({origin:"http://localhost:3000"}));
app.use(express.json());
// Home
app.get("/",(req,res)=>{
  res.send("Chatbox Backend Running");
});
// Register
app.post("/api/auth/register",async(req,res)=>{
  try{
    const {username,email,password}=req.body;
    if(!username||!email||!password){
      return res.status(400).json({message:"All fields required"});
    }
    const existing=await User.findOne({email:email.toLowerCase()});
    if(existing){
      return res.status(409).json({message:"Email already exists"});
    }
    const hashedPassword=await bcrypt.hash(password,10);
    const user=await User.create({
      username,
      email:email.toLowerCase(),
      password:hashedPassword
    });
    res.status(201).json({
      message:"Registration successful",
      user
    });
  }catch(error){
    res.status(500).json({message:error.message});
  }
});
// Login
app.post("/api/auth/login",async(req,res)=>{
  try{
    const {email,password}=req.body;
    const user=await User.findOne({
      email:email.toLowerCase()
    }).select("+password");
    if(!user||!(await bcrypt.compare(password,user.password))){
      return res.status(401).json({message:"Invalid login details"});
    }

    const token=jwt.sign(
      {id:user._id},
      process.env.JWT_SECRET,
      {expiresIn:"1d"}
    );

    res.json({
      message:"Login successful",
      token,
      user:{
        id:user._id,
        username:user.username,
        email:user.email
      }
    });

  }catch(error){
    res.status(500).json({message:error.message});
  }
});

// Authentication
function auth(req,res,next){
  const token=req.headers.authorization?.split(" ")[1];

  if(!token){
    return res.status(401).json({message:"Login required"});
  }

  try{
    const decoded=jwt.verify(token,process.env.JWT_SECRET);
    req.userId=decoded.id;
    next();
  }catch{
    res.status(401).json({message:"Invalid token"});
  }
}
// Get Users
app.get("/api/users",auth,async(req,res)=>{
  const users=await User.find({
    _id:{$ne:req.userId}
  }).select("username email isOnline lastSeen");
  res.json(users);
});
// Create Group
app.post("/api/groups",auth,async(req,res)=>{
  try{
    const {name,memberIds=[]}=req.body;
    if(!name){
      return res.status(400).json({message:"Group name required"});
    }
    const members=[...new Set([...memberIds,req.userId])];
    const group=await Group.create({
      name,
      members,
      createdBy:req.userId
    });
    res.status(201).json(group);
  }catch(error){
    res.status(500).json({message:error.message});
  }
});
// Get Groups
app.get("/api/groups",auth,async(req,res)=>{
  const groups=await Group.find({members:req.userId});
  res.json(groups);
});
// Private Message History
app.get("/api/messages/:userId",auth,async(req,res)=>{
  const messages=await Message.find({
    chatType:"private",
    $or:[
      {senderId:req.userId,receiverId:req.params.userId},
      {senderId:req.params.userId,receiverId:req.userId}
    ]
  }).sort({createdAt:1});
  res.json(messages);
});
// Group Message History
app.get("/api/messages/group/:roomId",auth,async(req,res)=>{
  const group=await Group.findOne({
    _id:req.params.roomId,
    members:req.userId
  });
  if(!group){
    return res.status(403).json({message:"Not a group member"});
  }
  const messages=await Message.find({
    chatType:"group",
    groupId:req.params.roomId
  }).sort({createdAt:1});
  res.json(messages);
});
// Socket.io Setup
const io=new Server(server,{
  cors:{
    origin:"http://localhost:3000"
  }
});
// Socket Login
io.use((socket,next)=>{
  try{
    const token=socket.handshake.auth.token;
    const decoded=jwt.verify(token,process.env.JWT_SECRET);
    socket.userId=decoded.id;
    next();
  }catch{
    next(new Error("Authentication failed"));
  }
});
socketHandler(io);
// Start Server
const PORT=process.env.PORT||5000;
async function startServer(){
  await connectDB();
  server.listen(PORT,()=>{
    console.log("Chatbox server running on port "+PORT);
  });
  
}
startServer();