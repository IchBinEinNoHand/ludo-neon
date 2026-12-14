const $=id=>document.getElementById(id);
const screens=["home","setup","online","lobby","game"];
const colors=LudoRules.COLORS, colorNames={red:"Rot",blue:"Blau",green:"Grün",yellow:"Gelb"};
let players=[],turn=0,dice=0,finished=false,validMoves=[],sixCount=0;
const path=[];
for(let c=1;c<=5;c++)path.push([6,c]);
for(let r=5;r>=0;r--)path.push([r,6]);
path.push([0,7],[0,8]);
for(let r=1;r<=5;r++)path.push([r,8]);
for(let c=9;c<=14;c++)path.push([6,c]);
path.push([7,14],[8,14]);
for(let c=13;c>=9;c--)path.push([8,c]);
for(let r=9;r<=14;r++)path.push([r,8]);
path.push([14,7],[14,6]);
for(let r=13;r>=9;r--)path.push([r,6]);
for(let c=5;c>=0;c--)path.push([8,c]);
path.push([7,0],[6,0]);
const starSquares=new Set([8,21,34,47]); // only the four visible star fields
const homes={
 yellow:[[1,1],[1,3],[3,1],[3,3]], red:[[1,11],[1,13],[3,11],[3,13]],
 blue:[[9,1],[9,3],[11,1],[11,3]], green:[[9,11],[9,13],[11,11],[11,13]]
};
const lanes={
 yellow:[[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],
 red:[[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],
 green:[[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]],
 blue:[[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]]
};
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
let supabaseClient=null, roomChannel=null, activeRoom=null, remoteGame=false, remoteState=null;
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
 if(session?.user)return session.user;
 const {data,error}=await client.auth.signInAnonymously();
 if(error)throw error;
 if(!data.user)throw new Error("Gastkonto konnte nicht erstellt werden.");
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
 const {data,error}=await getSupabase().from("game_states").select("state").eq("room_id",activeRoom.id).single();
 if(error)throw error;
 const state=data.state;
 if(!state?.players?.length)return;
 remoteState=state;remoteGame=true;
 players=state.players.map(p=>({color:p.color,name:p.name,pieces:p.pieces.map(Number),user_id:p.user_id}));
 turn=Number(state.turn)||0;dice=state.dice===null?0:Number(state.dice)||0;
 finished=!!state.finished;sixCount=Number(state.six_count)||0;
 validMoves=dice&&!finished?LudoRules.validMoves(players,turn,dice):[];
 render();
 $("onlineGameNote").classList.remove("hidden");
 if(!$("game").classList.contains("hidden"))return;
 show("game");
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
(async()=>{try{const saved=JSON.parse(localStorage.getItem("ludo-neon-room")||"null");if(!saved?.id)return;const client=getSupabase();const {data:{session}}=await client.auth.getSession();if(!session?.user)return;activeRoom={id:saved.id,room_code:saved.code,status:"waiting",max_players:4};await refreshLobby();subscribeToRoom();}catch{/* Kein automatischer Wiederbeitritt: Nutzer kann den Code erneut eingeben. */}})();
$("startGame").onclick=()=>{remoteGame=false;remoteState=null;$("onlineGameNote").classList.add("hidden");let n=+$("playerCount").value;players=selectedColors(n).map((c,i)=>({color:c,name:$("name"+i).value.trim()||colorNames[c],pieces:[-1,-1,-1,-1]}));turn=0;dice=0;finished=false;sixCount=0;render();show("game")};
$("newGame").onclick=()=>{if(confirm("Spiel wirklich neu starten?")){$("startGame").click();}};
function cellKey(r,c){return r+"-"+c}
const hex={red:"#ff4f6d",blue:"#4ea4ff",green:"#2fe3a0",yellow:"#ffd23f"};
function render(){
 const grid=$("boardGrid"),layer=$("tokenLayer");grid.innerHTML="";layer.innerHTML="";
 const trackMap=new Map(path.map((p,i)=>[cellKey(...p),i]));
 const laneMap=new Map();Object.entries(lanes).forEach(([color,coords])=>coords.forEach(p=>laneMap.set(cellKey(...p),color)));
 const homeSlotMap=new Map(Object.entries(homes).flatMap(([color,coords])=>coords.map(([r,c])=>[cellKey(r,c),color])));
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
   if(homeSlotMap.has(k))el.classList.add("home-slot","c-"+homeSlotMap.get(k));

   if(startMap.has(k))el.classList.add("start","c-"+startMap.get(k));
   if(laneMap.has(k))el.classList.add("lane","c-"+laneMap.get(k));
   if(trackMap.has(k)){
     el.classList.add("track-cell");
     if(starSquares.has(trackMap.get(k)))el.classList.add("safe");
   }
   grid.append(el);
 }
 const center=document.createElement("div");center.className="center-art";center.setAttribute("aria-hidden","true");
 const mark=document.createElement("span");mark.className="board-mark";
 const markName=document.createElement("b");markName.textContent="BEYER";mark.append(markName);
 const markEdition=document.createElement("small");markEdition.textContent="LUDO";mark.append(markEdition);
 center.append(mark);grid.append(center);
 const stack=new Map();
 players.forEach(p=>p.pieces.forEach((pos,i)=>{
   let coords;
   if(pos===-1)coords=homes[p.color][i];
   else if(pos<52)coords=path[LudoRules.absOf(p.color,pos)];
   else coords=lanes[p.color][Math.min(pos-52,5)];
   const k=cellKey(...coords),n=stack.get(k)||0;stack.set(k,n+1);
   const tok=document.createElement("button");
   tok.className="token c-"+p.color+(pos===-1?" home-token":"")+(p===players[turn]&&validMoves.includes(i)?" selectable":"");
   tok.style.setProperty("--x",coords[1]);tok.style.setProperty("--y",coords[0]);
   if(n){const offsets=[[18,-18],[-18,18],[18,18],[-18,-18]];const [dx,dy]=offsets[(n-1)%offsets.length];tok.style.setProperty("--dx",dx+"%");tok.style.setProperty("--dy",dy+"%");tok.style.setProperty("--s",n>1?".78":"1");}
   tok.append(humanFigure(p.color,"piece-"+players.indexOf(p)+"-"+i));
   tok.setAttribute("aria-label",p.name+" – Figur "+(i+1));tok.onclick=()=>move(i);layer.append(tok);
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
 $("roll").disabled=!!dice||finished;$("roll").classList.toggle("ready",!$("roll").disabled);$("roll").classList.toggle("has-value",!!dice);
 $("playerStrip").innerHTML=players.map((q,i)=>`<div class="player-chip c-${q.color} ${i===turn?"active":""}"><span class="dot"></span><span class="pc-copy"><span class="pc-name"></span><span class="pc-meta">${q.pieces.filter(x=>x===57).length}/4 im Ziel</span></span></div>`).join("");
 [...$("playerStrip").querySelectorAll(".pc-name")].forEach((el,i)=>el.textContent=players[i].name);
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
 const defs=add("defs",{});
 const gradient=(name,x2,y2,stops)=>{
  const g=add("linearGradient",{id:id+"-"+name,x1:"0",y1:"0",x2,y2},defs);
  stops.forEach(([offset,color])=>add("stop",{offset,"stop-color":color},g));
 };
 const [main,light,dark]=piecePaint[color];
 gradient("cloth","1","1",[["0",light],[".48",main],["1",dark]]);
 gradient("skin","1","1",[["0","#ffe5c5"],[".62","#e4a77b"],["1","#a95e42"]]);
 gradient("hair","1","1",[["0","#593a2b"],["1","#211b25"]]);
 add("ellipse",{cx:"25",cy:"59",rx:"13",ry:"3.5",fill:"#07101e",opacity:".4"});
 add("path",{d:"M19 43h8l-1 13-4 3-4-3 1-13zm7 0h7l3 13-4 3-5-3-1-13z",fill:"url(#"+id+"-cloth)",stroke:"#ffffff88","stroke-width":".7"});
 add("path",{d:"M20 53l5 2-1 5-9 1c-1-1 0-3 2-4l3-4zm12 0 5 1 4 5c0 1-2 2-4 1l-7-2 2-5z",fill:"#17243a",stroke:"#ffffff88","stroke-width":".7","stroke-linejoin":"round"});
 add("path",{d:"M17 25c-3 1-5 5-7 11l-3 7c-.8 2 2 3 3.4 1.7L17 37l4-7zm15 0c3 1 5 5 7 11l3 7c.8 2-2 3-3.4 1.7L32 37l-4-7z",fill:"url(#"+id+"-cloth)",stroke:"#ffffffa8","stroke-width":"1","stroke-linejoin":"round"});
 add("path",{d:"M17 26c1-3 4-5 8-5s8 2 9 5l2 15-5 5H19l-4-5z",fill:"url(#"+id+"-cloth)",stroke:"#ffffffd0","stroke-width":"1"});
 add("path",{d:"M22 23h7l1 5-4 3-5-3z",fill:"url(#"+id+"-skin)"});
 add("ellipse",{cx:"25.5",cy:"14.5",rx:"8.5",ry:"9.5",fill:"url(#"+id+"-skin)",stroke:"#ffffff66","stroke-width":".7"});
 add("path",{d:"M17 14c.2-7 4-11 9-11 5.2 0 8.5 4 8.5 10-2-2.2-3.4-3.4-5.8-4.1-3.1 2.2-6.4 3.1-11.7 3.6z",fill:"url(#"+id+"-hair)"});
 add("path",{d:"M19 18c1 4 3 6 6.5 6 3.4 0 5.7-2 6.8-5.5-2.3 1.1-4.3 1-5.7-.5-2.1 1-4.6 1.1-7.6 0z",fill:"#c97757",opacity:".8"});
 add("ellipse",{cx:"22.5",cy:"15",rx:".8",ry:"1.1",fill:"#283044"});
 add("ellipse",{cx:"29",cy:"15",rx:".8",ry:"1.1",fill:"#283044"});
 add("path",{d:"M23 18.5c1.6 1.2 3.3 1.2 4.8 0",fill:"none",stroke:"#874838","stroke-width":".8","stroke-linecap":"round"});
 add("path",{d:"M19 27c2 2 8 3 12 0",fill:"none",stroke:"#ffffff","stroke-opacity":".48","stroke-width":"1.1"});
 return svg;
}
$("roll").onclick=async()=>{
 if(dice||finished)return;
 if(remoteGame){
  try{const {data,error}=await getSupabase().rpc("roll_game_dice",{p_room_id:activeRoom.id});if(error)throw error;remoteState=data;await refreshRemoteGame();}
  catch(e){$("status").textContent=e.message||"Würfeln fehlgeschlagen.";}
  return;
 }
 dice=1+Math.floor(Math.random()*6);
 setDice(dice);
 $("dice").classList.remove("rolling");void $("dice").offsetWidth;$("dice").classList.add("rolling");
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
};
async function move(i){
 if(!validMoves.includes(i)||!dice)return;
 if(remoteGame){
  try{const {data,error}=await getSupabase().rpc("move_game_piece",{p_room_id:activeRoom.id,p_piece:i});if(error)throw error;remoteState=data;await refreshRemoteGame();}
  catch(e){$("status").textContent=e.message||"Zug konnte nicht ausgeführt werden.";}
  return;
 }
 const p=players[turn],result=LudoRules.applyMove(players,turn,i,dice);
 const captured=result.captured>0,reachedHome=result.reachedGoal;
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

