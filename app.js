const $=id=>document.getElementById(id);
const screens=["home","setup","online","lobby","game"];
const colors=LudoRules.COLORS, colorNames={red:"Rot",blue:"Blau",green:"Grün",yellow:"Gelb"};
let players=[],turn=0,dice=0,finished=false,validMoves=[],sixCount=0;
let moving=false,rollingDice=false,remoteRefreshBusy=false,remoteRefreshQueued=false;
const path=LudoRules.TRACK_PATH;
const starSquares=new Set([...LudoRules.STAR_SQUARES, ...Object.values(LudoRules.START_INDEX)]);
const homes=LudoRules.HOME_SLOTS;
const lanes=LudoRules.HOME_LANES;
function show(id){screens.forEach(s=>$(s).classList.toggle("hidden",s!==id));}
function selectedColors(n){return LudoRules.colorsForPlayerCount(n)}
function makeNameInputs(){let n=+$("playerCount").value;$("names").innerHTML="";selectedColors(n).forEach((c,i)=>{let row=document.createElement("div");row.className="name-row c-"+c;row.innerHTML='<span class="dot"></span><span class="tag">'+colorNames[c]+'</span>';let inp=document.createElement("input");inp.maxLength=20;inp.placeholder=colorNames[c]+" – Spielername";inp.value=colorNames[c];inp.id="name"+i;row.insertBefore(inp,row.lastChild);$("names").append(row);});}
$("localBtn").onclick=()=>{show("setup");makeNameInputs()};
$("playerCount").onchange=makeNameInputs;
$("backHome").onclick=()=>show("home");$("backOnline").onclick=()=>show("home");
$("onlineBtn").onclick=()=>show("online");

// Supabase-Konfiguration: Publishable Key ist für Browser-Apps vorgesehen.
const SUPABASE_URL="https://dxvmqltmwlsnttppaumz.supabase.co";
const SUPABASE_PUBLISHABLE_KEY="sb_publishable_TA-8eBF487EE-RkrUm96Ww_Le-wbYRF";
let supabaseClient=null, roomChannel=null, activeRoom=null, remoteGame=false, remoteState=null, currentUserId=null;
function setOnlineMessage(message,isError=false){const el=$("onlineFeedback");if(el){el.textContent=message;el.classList.toggle("error",isError);}}
function getSupabase(){
 if(supabaseClient)return supabaseClient;
 if(!window.supabase?.createClient)throw new Error("Supabase-Bibliothek konnte nicht geladen werden. Bitte Internetverbindung prüfen.");
 supabaseClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 return supabaseClient;
}
async function ensureGuest(){
 const client=getSupabase();
 const {data:{session},error:sessionError}=await client.auth.getSession();
 if(sessionError)throw sessionError;
 if(session?.user){currentUserId=session.user.id;return session.user;}
 const {data,error}=await client.auth.signInAnonymously();
 if(error)throw error;
 if(!data.user)throw new Error("Gastkonto konnte nicht erstellt werden.");
 currentUserId=data.user.id;
 return data.user;
}
function cleanOnlineName(){
 const name=$("onlineName").value.trim();
 if(name.length<1||name.length>20)throw new Error("Bitte gib einen Namen mit 1 bis 20 Zeichen ein.");
 return name;
}
async function showLobby(room,players){
 activeRoom=room;
 localStorage.setItem("ludo-neon-room",JSON.stringify({id:room.id,code:room.room_code}));
 $("lobbyCode").textContent=room.room_code;
 $("lobbyStatus").textContent=room.status==="waiting"?"Warte auf Mitspieler":room.status==="playing"?"Spiel läuft":"Spiel beendet";
 $("lobbyCount").textContent=`${players.length} / ${room.max_players} Spieler`;
 $("lobbyPlayers").innerHTML=players.map((p,i)=>`<div class="lobby-player"><span class="seat">${p.seat}</span><span class="lobby-player-name"></span><span class="host-tag">${p.is_host?"HOST":"SPIELER"}</span></div>`).join("");
 [...$("lobbyPlayers").querySelectorAll(".lobby-player-name")].forEach((el,i)=>el.textContent=players[i].display_name);
 const {data:{session}}=await getSupabase().auth.getSession().catch(()=>({data:{session:null}}));
 const ready=players.length===room.max_players&&LudoRules.isValidPlayerCount(room.max_players);
 const isHost=players.some(p=>p.is_host && p.user_id===session?.user?.id);
 $("startOnlineGame").classList.toggle("hidden",!ready||!isHost);
 $("lobbyMessage").textContent=ready?"Alle Plätze sind belegt. Der Gastgeber kann die Partie starten.":"Für diese Partie werden genau "+room.max_players+" Spieler benötigt.";
 show("lobby");
}
async function refreshLobby(){
 if(!activeRoom)return;
 const client=getSupabase();
 const [{data:room,error:roomError},{data:players,error:playersError}]=await Promise.all([
  client.from("game_rooms").select("id,room_code,status,max_players").eq("id",activeRoom.id).single(),
  client.from("game_players").select("id,user_id,display_name,seat,is_host").eq("room_id",activeRoom.id).order("seat")
 ]);
 if(roomError)throw roomError;if(playersError)throw playersError;
 if(room.status==="playing"||room.status==="finished"){await refreshRemoteGame();return;}
 await showLobby(room,players);
}
function subscribeToRoom(){
 if(roomChannel){getSupabase().removeChannel(roomChannel);roomChannel=null;}
 if(!activeRoom)return;
 const client=getSupabase();
 roomChannel=client.channel("ludo-room-"+activeRoom.id)
  .on("postgres_changes",{event:"*",schema:"public",table:"game_players",filter:"room_id=eq."+activeRoom.id},()=>refreshLobby().catch(e=>setOnlineMessage(e.message,true)))
  .on("postgres_changes",{event:"UPDATE",schema:"public",table:"game_rooms",filter:"id=eq."+activeRoom.id},()=>refreshLobby().catch(e=>setOnlineMessage(e.message,true)))
  .on("postgres_changes",{event:"UPDATE",schema:"public",table:"game_states",filter:"room_id=eq."+activeRoom.id},()=>refreshRemoteGame().catch(e=>setOnlineMessage(e.message,true)))
  .subscribe((status)=>{if(status==="CHANNEL_ERROR")$("lobbyMessage").textContent="Lobby-Verbindung unterbrochen. Bitte Seite neu laden.";});
}
$("createRoom").onclick=async()=>{
 const button=$("createRoom");button.disabled=true;setOnlineMessage("Verbinde mit BEYER LUDO …");
 try{
  const name=cleanOnlineName(),client=getSupabase();await ensureGuest();
  const {data,error}=await client.rpc("create_game_room",{p_display_name:name,p_max_players:+$("onlinePlayerCount").value});
  if(error)throw error;
  const result=Array.isArray(data)?data[0]:data;if(!result?.room_id||!result?.room_code)throw new Error("Der Server hat keinen gültigen Spielraum zurückgegeben.");
  activeRoom={id:result.room_id,room_code:result.room_code,status:"waiting",max_players:+$("onlinePlayerCount").value};
  await refreshLobby();subscribeToRoom();
 }catch(e){setOnlineMessage(e.message||"Raum konnte nicht erstellt werden.",true);}
 finally{button.disabled=false;}
};
$("joinRoom").onclick=async()=>{
 const button=$("joinRoom");button.disabled=true;setOnlineMessage("Suche Spielraum …");
 try{
  const name=cleanOnlineName(),code=$("roomCode").value.trim().toUpperCase();
  if(!/^[A-Z0-9]{6}$/.test(code))throw new Error("Bitte einen gültigen sechsstelligen Code eingeben.");
  const client=getSupabase();await ensureGuest();
  const {data,error}=await client.rpc("join_game_room",{p_room_code:code,p_display_name:name});
  if(error)throw error;
  const result=Array.isArray(data)?data[0]:data;if(!result?.room_id)throw new Error("Beitritt fehlgeschlagen.");
  const {data:room,error:roomError}=await client.from("game_rooms").select("id,room_code,status,max_players").eq("id",result.room_id).single();
  if(roomError)throw roomError;activeRoom=room;await refreshLobby();subscribeToRoom();
 }catch(e){setOnlineMessage(e.message||"Beitritt fehlgeschlagen.",true);}
 finally{button.disabled=false;}
};
$("shareRoom").onclick=async()=>{
 if(!activeRoom)return;const text="Spiele BEYER LUDO mit mir! Raumcode: "+activeRoom.room_code;
 try{if(navigator.share)await navigator.share({title:"BEYER LUDO",text});else{await navigator.clipboard.writeText(activeRoom.room_code);$("shareRoom").textContent="Code kopiert ✓";}}
 catch(e){if(e.name!=="AbortError")setOnlineMessage("Teilen nicht möglich. Code: "+activeRoom.room_code,true);}
};
$("backLobby").onclick=()=>show("online");

async function refreshRemoteGame(){
 if(!activeRoom)return;
 if(remoteRefreshBusy){remoteRefreshQueued=true;return;}
 remoteRefreshBusy=true;
 try{
  const {data,error}=await getSupabase().from("game_states").select("state").eq("room_id",activeRoom.id).single();
  if(error)throw error;
  const state=data.state;
  if(!state?.players?.length)return;
  const wasRemoteGame=remoteGame,previousDice=dice;
  const previousPlayers=players.map(p=>({...p,pieces:[...p.pieces]}));
  const nextPlayers=state.players.map(p=>({color:p.color,name:p.name,pieces:p.pieces.map(Number),user_id:p.user_id}));
  const nextDice=state.dice===null?0:Number(state.dice)||0;
  const samePlayers=wasRemoteGame&&previousPlayers.length===nextPlayers.length&&previousPlayers.every((p,i)=>p.color===nextPlayers[i].color);
  if(samePlayers){
   const moved=findProgressChange(previousPlayers,nextPlayers);
   if(moved){
    const token=findPieceToken(moved.playerIndex,moved.pieceIndex);
    const captured=getCapturedPieces(previousPlayers,nextPlayers);
    moving=true;
    try{
     await animatePieceSteps(token,moved.color,moved.pieceIndex,moved.from,moved.to);
     await Promise.all(captured.map(animateCapturedToken));
    }finally{moving=false;}
   }
  }
  if(wasRemoteGame&&previousDice===0&&nextDice>0){
   rollingDice=true;
   try{await animateDiceRoll(nextDice);}finally{rollingDice=false;}
  }
  remoteState=state;remoteGame=true;players=nextPlayers;
  turn=Number(state.turn)||0;dice=nextDice;
  finished=!!state.finished;sixCount=Number(state.six_count)||0;
  validMoves=dice&&!finished?LudoRules.validMoves(players,turn,dice):[];
  render();
  $("onlineGameNote").classList.remove("hidden");
  if($("game").classList.contains("hidden"))show("game");
 }finally{
  remoteRefreshBusy=false;
  if(remoteRefreshQueued){
   remoteRefreshQueued=false;
   setTimeout(()=>refreshRemoteGame().catch(e=>setOnlineMessage(e.message,true)),0);
  }
 }
}
async function startOnlineGame(){
 if(!activeRoom)return;
 const button=$("startOnlineGame");button.disabled=true;
 try{
  const {data,error}=await getSupabase().rpc("start_game_room",{p_room_id:activeRoom.id});
  if(error)throw error;
  remoteState=data;await refreshRemoteGame();
 }catch(e){$("lobbyMessage").textContent=e.message||"Spiel konnte nicht gestartet werden.";}
 finally{button.disabled=false;}
}
$("startOnlineGame").onclick=startOnlineGame;
$("passOnlineTurn").onclick=async()=>{
 try{const {data,error}=await getSupabase().rpc("pass_game_turn",{p_room_id:activeRoom.id});if(error)throw error;remoteState=data;await refreshRemoteGame();}
 catch(e){$("status").textContent=e.message||"Zug konnte nicht beendet werden.";}
};

// Einen zuletzt verwendeten Raum nach einem Reload wieder öffnen, sofern die Sitzung noch Mitglied ist.
(async()=>{try{const saved=JSON.parse(localStorage.getItem("ludo-neon-room")||"null");if(!saved?.id)return;const client=getSupabase();const {data:{session}}=await client.auth.getSession();if(!session?.user)return;currentUserId=session.user.id;activeRoom={id:saved.id,room_code:saved.code,status:"waiting",max_players:4};await refreshLobby();subscribeToRoom();}catch{/* Kein automatischer Wiederbeitritt: Nutzer kann den Code erneut eingeben. */}})();
$("startGame").onclick=()=>{remoteGame=false;remoteState=null;$("onlineGameNote").classList.add("hidden");let n=+$("playerCount").value;players=selectedColors(n).map((c,i)=>({color:c,name:$("name"+i).value.trim()||colorNames[c],pieces:[-1,-1,-1,-1]}));turn=0;dice=0;finished=false;sixCount=0;render();show("game")};
$("newGame").onclick=()=>{if(confirm("Spiel wirklich neu starten?")){$("startGame").click();}};
function cellKey(r,c){return r+"-"+c}
const hex={red:"#ff4f6d",blue:"#4ea4ff",green:"#2fe3a0",yellow:"#ffd23f"};
function render(){
 const grid=$("boardGrid"),layer=$("tokenLayer");grid.innerHTML="";layer.innerHTML="";
 const trackMap=new Map(path.map((p,i)=>[cellKey(...p),i]));
 const laneMap=new Map();Object.entries(lanes).forEach(([color,coords])=>coords.forEach(p=>laneMap.set(cellKey(...p),color)));
 const startMap=new Map(Object.entries(LudoRules.START_INDEX).map(([color,i])=>[cellKey(...path[i]),color]));

 for(let r=0;r<15;r++)for(let c=0;c<15;c++){
   const el=document.createElement("div");el.className="cell";
   const k=cellKey(r,c);
   const yard=r<6&&c<6?"yellow":r<6&&c>8?"red":r>8&&c<6?"blue":r>8&&c>8?"green":null;
   if(yard){
     el.classList.add("yard-cell","c-"+yard);
     const inPad=(r>=1&&r<=4&&(c>=1&&c<=4))||
       (r>=1&&r<=4&&(c>=10&&c<=13))||
       (r>=10&&r<=13&&(c>=1&&c<=4))||
       (r>=10&&r<=13&&(c>=10&&c<=13));
     if(inPad)el.classList.add("home-pad");
   }
   if(startMap.has(k))el.classList.add("start","c-"+startMap.get(k));
   if(laneMap.has(k))el.classList.add("lane","c-"+laneMap.get(k));
   if(trackMap.has(k)){
     el.classList.add("track-cell");
     if(starSquares.has(trackMap.get(k)))el.classList.add("safe");
   }
   grid.append(el);
 }
 Object.entries(homes).forEach(([color,points])=>points.forEach(([row,col])=>{
   const spot=document.createElement("span");spot.className="home-spot c-"+color;
   spot.style.setProperty("--x",col);spot.style.setProperty("--y",row);grid.append(spot);
 }));
 const svgNS="http://www.w3.org/2000/svg";
 const center=document.createElement("div");center.className="center-art";center.setAttribute("aria-hidden","true");
 const triangles=document.createElementNS(svgNS,"svg");triangles.classList.add("center-triangles");triangles.setAttribute("viewBox","0 0 100 100");triangles.setAttribute("preserveAspectRatio","none");triangles.setAttribute("focusable","false");
 Object.entries(LudoRules.CENTER_TRIANGLES).forEach(([color,points])=>{
   const triangle=document.createElementNS(svgNS,"polygon");triangle.classList.add("center-triangle","c-"+color);triangle.dataset.color=color;
   triangle.setAttribute("points",points.map(([x,y])=>x+","+y).join(" "));triangles.append(triangle);
 });
 const hub=document.createElementNS(svgNS,"polygon");hub.classList.add("center-hub");hub.setAttribute("points","50,28 72,50 50,72 28,50");triangles.append(hub);center.append(triangles);
 const mark=document.createElement("span");mark.className="board-mark";
 const markLogo=document.createElement("img");markLogo.src="assets/beyer-ludo-icon.svg";markLogo.alt="BEYER LUDO";
 mark.append(markLogo);center.append(mark);grid.append(center);
 const stack=new Map();
 players.forEach(p=>p.pieces.forEach((pos,i)=>{
   const coords=LudoRules.boardCoordinate(p.color,pos,i);
   const k=cellKey(...coords),n=stack.get(k)||0;stack.set(k,n+1);
   const tok=document.createElement("button");
   tok.className="token c-"+p.color+(pos===-1?" home-token":"")+(p===players[turn]&&validMoves.includes(i)?" selectable":"");
   const playerIndex=players.indexOf(p);
   tok.dataset.playerIndex=playerIndex;tok.dataset.pieceIndex=i;
   const isOwnTurn=playerIndex===turn&&(!remoteGame||p.user_id===currentUserId);
   tok.disabled=!isOwnTurn;
   const homePoint=pos===-1?0.5:0;
   tok.style.setProperty("--x",coords[1]-homePoint);tok.style.setProperty("--y",coords[0]-homePoint);
   if(n){const offsets=[[18,-18],[-18,18],[18,18],[-18,-18]];const [dx,dy]=offsets[(n-1)%offsets.length];tok.style.setProperty("--dx",dx+"%");tok.style.setProperty("--dy",dy+"%");tok.style.setProperty("--s",n>1?".78":"1");}
   tok.append(humanFigure(p.color,"piece-"+players.indexOf(p)+"-"+i));
   tok.setAttribute("aria-label",p.name+" – Figur "+(i+1));
   tok.onclick=()=>move(playerIndex,i);layer.append(tok);
 }));
 let p=players[turn];$("turnName").textContent=p.name;$("turnColor").textContent=colorNames[p.color].toUpperCase();
 $("game").style.setProperty("--pc",hex[p.color]);
 $("status").textContent=finished?"Spiel beendet":validMoves.length?"Wähle eine markierte Figur":dice?"Kein Zug möglich":"Warte auf den Würfel";
 $("passOnlineTurn").classList.toggle("hidden",!(remoteGame&&dice&&!finished&&validMoves.length===0));
 $("passOnlineTurn").textContent=dice===6?"Noch einmal würfeln":"Zug überspringen";
 $("newGame").disabled=remoteGame;
 $("prompt").textContent=validMoves.length?"Welche Figur ziehst du?":"Bereit?";
 $("subPrompt").textContent=dice?`Du hast eine ${dice} gewürfelt.`:"Würfle, um deinen Zug zu beginnen.";
 setDice(dice);
 $("roll").disabled=!!dice||finished||moving||rollingDice;$("roll").classList.toggle("ready",!$("roll").disabled);$("roll").classList.toggle("has-value",!!dice);
 $("playerStrip").innerHTML=players.map((q,i)=>`<div class="player-chip c-${q.color} ${i===turn?"active":""}"><span class="dot"></span><span class="pc-copy"><span class="pc-name"></span><span class="pc-meta">${q.pieces.filter(x=>x===57).length}/4 im Ziel</span></span></div>`).join("");
 [...$("playerStrip").querySelectorAll(".pc-name")].forEach((el,i)=>el.textContent=players[i].name);
}
function findPieceToken(playerIndex,pieceIndex){
 return $("tokenLayer").querySelector(`.token[data-player-index="${playerIndex}"][data-piece-index="${pieceIndex}"]`);
}
function findProgressChange(before,after){
 for(let playerIndex=0;playerIndex<Math.min(before.length,after.length);playerIndex++){
  for(let pieceIndex=0;pieceIndex<before[playerIndex].pieces.length;pieceIndex++){
   const from=before[playerIndex].pieces[pieceIndex],to=after[playerIndex].pieces[pieceIndex];
   if(to>from&&from>=-1)return{playerIndex,pieceIndex,color:after[playerIndex].color,from,to};
  }
 }
 return null;
}
function getCapturedPieces(before,after){
 const captured=[];
 for(let playerIndex=0;playerIndex<Math.min(before.length,after.length);playerIndex++){
  for(let pieceIndex=0;pieceIndex<before[playerIndex].pieces.length;pieceIndex++){
   if(before[playerIndex].pieces[pieceIndex]>=0&&after[playerIndex].pieces[pieceIndex]===-1){
    captured.push({playerIndex,pieceIndex,color:after[playerIndex].color});
   }
  }
 }
 return captured;
}
const motionReduced=()=>window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
function delay(ms){return new Promise(resolve=>setTimeout(resolve,motionReduced()?0:ms));}
function waitForAnimation(element,name,duration){
 if(!element||motionReduced())return Promise.resolve();
 return new Promise(resolve=>{
  let done=false;
  const finish=()=>{if(done)return;done=true;element.removeEventListener("animationend",onEnd);clearTimeout(timer);resolve();};
  const onEnd=event=>{if(event.target===element&&(!name||event.animationName===name))finish();};
  const timer=setTimeout(finish,duration+100);
  element.addEventListener("animationend",onEnd);
 });
}
async function animatePieceSteps(token,color,pieceIndex,from,to){
 if(!token)return;
 token.classList.remove("selectable","home-token");token.classList.add("moving");
 token.style.setProperty("--dx","0%");token.style.setProperty("--dy","0%");token.style.setProperty("--s","1");
 const steps=from<0?[to===0?0:to]:Array.from({length:Math.max(0,to-from)},(_,i)=>from+i+1);
 const figure=token.querySelector(".piece-figure");
 for(const progress of steps){
  const [row,col]=LudoRules.boardCoordinate(color,progress,pieceIndex);
  token.style.setProperty("--x",col);token.style.setProperty("--y",row);
  token.classList.remove("hop");void token.offsetWidth;token.classList.add("hop");
  await waitForAnimation(figure,"piece-hop",160);
 }
 token.classList.remove("hop","moving");
}
async function animateCapturedToken(capture){
 const token=findPieceToken(capture.playerIndex,capture.pieceIndex);
 if(!token)return;
 const effect=document.createElement("span");effect.className="capture-burst c-"+capture.color;
 effect.style.setProperty("--x",token.style.getPropertyValue("--x"));effect.style.setProperty("--y",token.style.getPropertyValue("--y"));
 $("tokenLayer").append(effect);
 token.classList.add("capture-hit");
 await delay(340);
 token.classList.remove("capture-hit");token.classList.add("capture-return");
 token.style.setProperty("--dx","0%");token.style.setProperty("--dy","0%");token.style.setProperty("--s","1");
 const [homeRow,homeCol]=homes[capture.color][capture.pieceIndex];
 token.style.setProperty("--x",homeCol-.5);token.style.setProperty("--y",homeRow-.5);
 await delay(500);
 effect.remove();
}
async function animateDiceRoll(finalValue){
 const die=$("dice");die.classList.remove("idle","rolling");void die.offsetWidth;die.classList.add("rolling");
 if(motionReduced()){setDice(finalValue);die.classList.remove("rolling");return;}
 const stop=waitForAnimation(die,"dice-roll-3d",900);
 for(let i=0;i<12;i++){die.dataset.value=1+Math.floor(Math.random()*6);await delay(70);}
 await stop;
 die.classList.remove("rolling");setDice(finalValue);
}
function setDice(v){const d=$("dice");d.dataset.value=v||5;d.classList.toggle("idle",!v);}
const piecePaint={
 yellow:["#ffd331","#fff2a1","#a65b00"],red:["#ff365d","#ffbdcc","#82152f"],
 green:["#18d498","#b0ffe4","#006c54"],blue:["#258cff","#b9e2ff","#173d91"]
};
function humanFigure(color,id){
 const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
 svg.setAttribute("class","piece-figure");svg.setAttribute("viewBox","0 0 48 64");
 svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");
 const add=(tag,attrs,parent=svg)=>{const el=document.createElementNS(ns,tag);for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);parent.append(el);return el;};
 const [main,light,dark]=piecePaint[color];
 const defs=add("defs",{});
 const grad=add("linearGradient",{id:id+"-pawn",x1:"0",y1:"0",x2:"1",y2:"1"},defs);
 [[0,light],[.38,main],[.78,dark],[1,"#081326"]].forEach(([offset,c])=>add("stop",{offset, "stop-color":c},grad));
 const shine=add("linearGradient",{id:id+"-shine",x1:"0",y1:"0",x2:"0",y2:"1"},defs);
 [[0,"#ffffffcc"],[.4,"#ffffff22"],[1,"#00000055"]].forEach(([offset,c])=>add("stop",{offset,"stop-color":c},shine));
 add("ellipse",{cx:24,cy:59,rx:16,ry:3.5,fill:"#020713",opacity:".65"});
 add("path",{d:"M10 49 C10 43 15 39 19 36 C16 32 14 28 14 22 C14 12 18 5 24 5 C30 5 34 12 34 22 C34 28 32 32 29 36 C34 39 38 43 38 49 L41 54 C42 58 38 60 24 60 C10 60 6 58 7 54 Z",fill:"url(#"+id+"-pawn)",stroke:"#ffffffb8","stroke-width":"1.5","stroke-linejoin":"round"});
 add("path",{d:"M12 48 C14 42 18 40 22 37 C19 33 17 28 17 22 C17 14 20 9 24 8 C19 16 21 29 27 36 C21 40 17 44 17 53 C15 53 13 51 12 48Z",fill:"url(#"+id+"-shine)",opacity:".9"});
 add("ellipse",{cx:19,cy:17,rx:4,ry:7,fill:"#ffffff",opacity:".22"});
 add("ellipse",{cx:24,cy:56,rx:14,ry:2.4,fill:"#ffffff",opacity:".2"});
 return svg;
}
$("roll").onclick=async()=>{
 if(dice||finished||moving||rollingDice)return;
 if(remoteGame){
  rollingDice=true;$("roll").disabled=true;$("roll").classList.remove("ready");
  try{const {data,error}=await getSupabase().rpc("roll_game_dice",{p_room_id:activeRoom.id});if(error)throw error;remoteState=data;await refreshRemoteGame();}
  catch(e){$("status").textContent=e.message||"Würfeln fehlgeschlagen.";}
  finally{rollingDice=false;if(!dice&&!finished)render();}
  return;
 }
 rollingDice=true;$("roll").disabled=true;$("roll").classList.remove("ready");
 try{
  const rolled=1+Math.floor(Math.random()*6);
  await animateDiceRoll(rolled);
  dice=rolled;
  const streak=LudoRules.resolveSixStreak(sixCount,dice);sixCount=streak.sixCount;
  if(streak.forfeitsTurn){
    render();$("status").textContent="Drei Sechsen hintereinander – Zug verfällt.";
    setTimeout(()=>{sixCount=0;nextTurn();},1100);return;
  }
  validMoves=LudoRules.validMoves(players,turn,dice);
  if(!validMoves.length){
    $("status").textContent="Kein gültiger Zug.";render();
    setTimeout(()=>{let bonus=dice===6;dice=0;validMoves=[];if(!bonus){sixCount=0;nextTurn();}else render();},900);return;
  }
  render();
 }finally{rollingDice=false;}
};
async function move(playerIndex,i){
 if(playerIndex!==turn||!validMoves.includes(i)||!dice||moving||rollingDice)return;
 if(remoteGame&&players[playerIndex]?.user_id!==currentUserId)return;
 if(remoteGame){
  moving=true;
  try{const {data,error}=await getSupabase().rpc("move_game_piece",{p_room_id:activeRoom.id,p_piece:i});if(error)throw error;remoteState=data;await refreshRemoteGame();}
  catch(e){$("status").textContent=e.message||"Zug konnte nicht ausgeführt werden.";}
  finally{moving=false;if(players.length)render();}
  return;
 }
 const before=players.map(player=>({...player,pieces:[...player.pieces]}));
 const movingPlayer=turn,p=players[movingPlayer],result=LudoRules.applyMove(players,movingPlayer,i,dice);
 const capturedPieces=getCapturedPieces(before,players),captured=capturedPieces.length>0,reachedHome=result.reachedGoal;
 moving=true;$("status").textContent="Figur zieht …";
 try{
  await animatePieceSteps(findPieceToken(movingPlayer,i),p.color,i,result.from,result.to);
  if(captured)await Promise.all(capturedPieces.map(animateCapturedToken));
 }finally{moving=false;}
 if(result.won){
   finished=true;dice=0;validMoves=[];render();
   $("status").textContent=p.name+" gewinnt!";
   $("prompt").textContent="🏆 "+p.name+" hat gewonnen!";
   $("subPrompt").textContent="Alle vier Figuren sind im Ziel.";return;
 }
 let bonus=dice===6||captured||reachedHome;
 dice=0;validMoves=[];
 if(!bonus){sixCount=0;nextTurn();}
 else{render();$("status").textContent=captured?"Figur geschlagen – Bonuswurf!":reachedHome?"Figur im Ziel – Bonuswurf!":"Sechs gewürfelt – Bonuswurf!";}
}
function nextTurn(){dice=0;validMoves=[];sixCount=0;turn=LudoRules.nextTurn(turn,players.length);render();}
document.querySelectorAll(".segmented").forEach(seg=>seg.addEventListener("click",e=>{const b=e.target.closest("button[data-value]");if(!b)return;seg.querySelectorAll("button").forEach(x=>x.setAttribute("aria-checked",x===b?"true":"false"));const inp=$(seg.id==="playerCountSeg"?"playerCount":"onlinePlayerCount");inp.value=b.dataset.value;if(inp.onchange)inp.onchange();}));
$("leaveGame").onclick=()=>show("home");
function showRules(){const m=$("modal");$("modalTitle").textContent="Spielregeln";$("modalIcon").textContent="✦";$("modalBody").innerHTML="";$("modalBody").append($("rulesTemplate").content.cloneNode(true));$("modalActions").innerHTML='<button class="btn btn-primary btn-block" data-close>Verstanden</button>';m.classList.remove("hidden");}
$("modal").addEventListener("click",e=>{if(e.target.closest("[data-close]"))$("modal").classList.add("hidden");});
$("rulesHome").onclick=showRules;$("rulesGame").onclick=showRules;
makeNameInputs();
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));

