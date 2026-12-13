const $=id=>document.getElementById(id);
const screens=["home","setup","online","lobby","game"];
const colors=["yellow","red","green","blue"], colorNames={red:"Rot",blue:"Blau",green:"Grün",yellow:"Gelb"};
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
const startIndex={yellow:0,red:13,green:26,blue:39};
const safeSquares=new Set([0,8,13,21,26,34,39,47]);
const homes={
 yellow:[[1,1],[1,3],[3,1],[3,3]], red:[[1,11],[1,13],[3,11],[3,13]],
 blue:[[10,1],[10,3],[12,1],[12,3]], green:[[10,11],[10,13],[12,11],[12,13]]
};
const lanes={
 yellow:[[7,1],[7,2],[7,3],[7,4],[7,5],[7,6]],
 red:[[1,7],[2,7],[3,7],[4,7],[5,7],[6,7]],
 green:[[7,13],[7,12],[7,11],[7,10],[7,9],[7,8]],
 blue:[[13,7],[12,7],[11,7],[10,7],[9,7],[8,7]]
};
function show(id){screens.forEach(s=>$(s).classList.toggle("hidden",s!==id));}
function makeNameInputs(){let n=+$("playerCount").value;$("names").innerHTML="";colors.slice(0,n).forEach((c,i)=>{let row=document.createElement("div");row.className="name-row c-"+c;row.innerHTML='<span class="dot"></span><span class="tag">'+colorNames[c]+'</span>';let inp=document.createElement("input");inp.maxLength=20;inp.placeholder=colorNames[c]+" – Spielername";inp.value=colorNames[c];inp.id="name"+i;row.insertBefore(inp,row.lastChild);$("names").append(row);});}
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
 $("startOnlineGame").classList.toggle("hidden",!players.some(p=>p.is_host && p.user_id===session?.user?.id));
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
 const button=$("createRoom");button.disabled=true;setOnlineMessage("Verbinde mit LUDO NEON …");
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
 if(!activeRoom)return;const text=`Spiele LUDO NEON mit mir! Raumcode: ${activeRoom.room_code}`;
 try{if(navigator.share)await navigator.share({title:"LUDO NEON",text});else{await navigator.clipboard.writeText(activeRoom.room_code);$("shareRoom").textContent="Code kopiert ✓";}}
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
 validMoves=dice&&!finished?players[turn].pieces.map((_,i)=>i).filter(i=>legal(players[turn],i,dice)):[];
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
$("startGame").onclick=()=>{remoteGame=false;remoteState=null;$("onlineGameNote").classList.add("hidden");let n=+$("playerCount").value;players=colors.slice(0,n).map((c,i)=>({color:c,name:$("name"+i).value.trim()||colorNames[c],pieces:[-1,-1,-1,-1]}));turn=0;dice=0;finished=false;sixCount=0;render();show("game")};
$("newGame").onclick=()=>{if(confirm("Spiel wirklich neu starten?")){$("startGame").click();}};
function cellKey(r,c){return r+"-"+c}
const hex={red:"#ff4f6d",blue:"#4ea4ff",green:"#2fe3a0",yellow:"#ffd23f"};
function render(){
 const grid=$("boardGrid"),layer=$("tokenLayer");grid.innerHTML="";layer.innerHTML="";
 let trackMap=new Map(path.map((p,i)=>[cellKey(...p),i]));
 let laneMap=new Map();Object.entries(lanes).forEach(([color,coords])=>coords.forEach((p,i)=>laneMap.set(cellKey(...p),color)));
 const startMap=new Map(Object.entries(startIndex).map(([c,i])=>[cellKey(...path[i]),c]));
 const homeMap=new Set(Object.values(homes).flat().map(p=>cellKey(...p)));
 for(let r=0;r<15;r++)for(let c=0;c<15;c++){
   let el=document.createElement("div");el.className="cell";
   let yard=r<6&&c<6?"yellow":r<6&&c>8?"red":r>8&&c<6?"blue":r>8&&c>8?"green":null;
   const k=cellKey(r,c);
   if(yard)el.classList.add("lane","yard-cell","c-"+yard);
   const isHomePad=!!yard && ((yard==="yellow" && r>=1 && r<=4 && c>=1 && c<=4) || (yard==="red" && r>=1 && r<=4 && c>=10 && c<=13) || (yard==="blue" && r>=10 && r<=13 && c>=1 && c<=4) || (yard==="green" && r>=10 && r<=13 && c>=10 && c<=13));
   if(isHomePad)el.classList.add("home-pad");
   if(homeMap.has(k))el.classList.add("home-slot");
   if(startMap.has(k)){el.classList.add("start","c-"+startMap.get(k));}
   else if(laneMap.has(k)){el.classList.add("lane","c-"+laneMap.get(k));}
   else if(trackMap.has(k)){
     el.classList.add("track-cell");
     if(safeSquares.has(trackMap.get(k)))el.classList.add("safe");
   }
   // Jede Feldfläche wird hier explizit gesetzt. So können ältere CSS-Regeln
   // weder die vier weißen Startfelder noch die Laufwege verfärben.
   const boardColors={yellow:"#f3c928",red:"#d92738",green:"#168b4b",blue:"#245fbd"};
   if(yard){
     // Use background shorthand to remove legacy gradients from .cell.lane.
     el.style.setProperty("background",isHomePad?"#f8fafc":boardColors[yard],"important");
     el.style.setProperty("border-color",isHomePad?"#f8fafc":"#dce3ec","important");
   }else if(startMap.has(k)){
     const color=startMap.get(k);
     el.style.setProperty("background",boardColors[color],"important");
     el.style.setProperty("border-color","#ffffff","important");
   }else if(laneMap.has(k)){
     const color=laneMap.get(k);
     el.style.setProperty("background",boardColors[color],"important");
     el.style.setProperty("border-color","#ffffff","important");
   }else if(trackMap.has(k)){
     el.style.setProperty("background","#f7f8fa","important");
     el.style.setProperty("border-color","#aeb8c6","important");
   }
   if(homeMap.has(k)){
     const color=yard;
     el.style.setProperty("background",`radial-gradient(circle,#ffffff 0 47%,${boardColors[color]} 49% 70%,#ffffff 72% 100%)`,"important");
     el.style.setProperty("border","2px solid #ffffff","important");
   }
   grid.append(el);
 }
 const center=document.createElement("div");
 center.className="center-art";
 center.setAttribute("aria-hidden","true");
 grid.append(center);
 const stack=new Map();
 players.forEach(p=>p.pieces.forEach((pos,i)=>{
   let coords;
   if(pos===-1)coords=homes[p.color][i];
   else if(pos<52)coords=path[(startIndex[p.color]+pos)%52];
   else coords=lanes[p.color][Math.min(pos-52,5)];
   const k=cellKey(...coords),n=stack.get(k)||0;stack.set(k,n+1);
   let tok=document.createElement("button");
   tok.className="token c-"+p.color+(p===players[turn]&&validMoves.includes(i)?" selectable":"");
   tok.style.setProperty("--x",coords[1]);tok.style.setProperty("--y",coords[0]);
   if(n){tok.style.setProperty("--dx",(n*18)+"%");tok.style.setProperty("--dy",(-n*18)+"%");tok.style.setProperty("--s",".8");}
   tok.innerHTML='<span class="piece"></span>';
   tok.setAttribute("aria-label",p.name+" – Figur "+(i+1));tok.onclick=()=>move(i);layer.append(tok);
 }));
 let p=players[turn];$("turnName").textContent=p.name;$("turnColor").textContent=colorNames[p.color].toUpperCase();
 $("game").style.setProperty("--pc",hex[p.color]);
 $("status").textContent=finished?"Spiel beendet":validMoves.length?"Wähle eine markierte Figur":dice?"Kein Zug möglich":"Warte auf den Würfel";
 $("passOnlineTurn").classList.toggle("hidden",!(remoteGame&&dice&&!finished&&validMoves.length===0));
 $("newGame").disabled=remoteGame;
 $("prompt").textContent=validMoves.length?"Welche Figur ziehst du?":"Bereit?";
 $("subPrompt").textContent=dice?`Du hast eine ${dice} gewürfelt.`:"Würfle, um deinen Zug zu beginnen.";
 setDice(dice);
 $("roll").disabled=!!dice||finished;$("roll").classList.toggle("ready",!$("roll").disabled);$("roll").classList.toggle("has-value",!!dice);
 $("playerStrip").innerHTML=players.map((q,i)=>`<div class="player-chip c-${q.color} ${i===turn?"active":""}"><span class="dot"></span><span class="pc-copy"><span class="pc-name"></span><span class="pc-meta">${q.pieces.filter(x=>x===57).length}/4 im Ziel</span></span></div>`).join("");
 [...$("playerStrip").querySelectorAll(".pc-name")].forEach((el,i)=>el.textContent=players[i].name);
}
function setDice(v){const d=$("dice");d.dataset.value=v||5;d.classList.toggle("idle",!v);}
function countOnTrack(abs){
 let count=0;
 for(const q of players)for(const x of q.pieces){
   if(x>=0&&x<52&&(startIndex[q.color]+x)%52===abs)count++;
 }
 return count;
}
function legal(p,i,d){
 const pos=p.pieces[i];
 if(pos===-1)return d===6;
 if(pos+d>57)return false; // ins Ziel muss exakt gewürfelt werden
 // Doppelfiguren bilden eine Blockade. Sie darf weder betreten noch übersprungen werden.
 for(let step=1;step<=d;step++){
   const progress=pos+step;
   if(progress>=52)break; // der eigene Zielweg ist separat
   const abs=(startIndex[p.color]+progress)%52;
   if(countOnTrack(abs)>=2)return false;
 }
 return true;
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
 if(dice===6)sixCount++;else sixCount=0;
 if(sixCount>=3){
   $("status").textContent="Drei Sechsen hintereinander – Zug verfällt.";
   render();setTimeout(()=>{sixCount=0;nextTurn();},1100);return;
 }
 validMoves=players[turn].pieces.map((_,i)=>i).filter(i=>legal(players[turn],i,dice));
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
 let p=players[turn],pos=p.pieces[i],captured=false;
 p.pieces[i]=pos===-1?0:pos+dice;
 if(p.pieces[i]<52){
   let abs=(startIndex[p.color]+p.pieces[i])%52;
   if(!safeSquares.has(abs)){
     players.filter(q=>q!==p).forEach(q=>q.pieces.forEach((x,j)=>{
       if(x>=0&&x<52&&(startIndex[q.color]+x)%52===abs){q.pieces[j]=-1;captured=true;}
     }));
   }
 }
 let reachedHome=p.pieces[i]===57;
 if(p.pieces.every(x=>x===57)){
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
function nextTurn(){dice=0;validMoves=[];sixCount=0;turn=(turn+1)%players.length;render();}
document.querySelectorAll(".segmented").forEach(seg=>seg.addEventListener("click",e=>{const b=e.target.closest("button[data-value]");if(!b)return;seg.querySelectorAll("button").forEach(x=>x.setAttribute("aria-checked",x===b?"true":"false"));const inp=$(seg.id==="playerCountSeg"?"playerCount":"onlinePlayerCount");inp.value=b.dataset.value;if(inp.onchange)inp.onchange();}));
$("leaveGame").onclick=()=>show("home");
function showRules(){const m=$("modal");$("modalTitle").textContent="Spielregeln";$("modalIcon").textContent="✦";$("modalBody").innerHTML="";$("modalBody").append($("rulesTemplate").content.cloneNode(true));$("modalActions").innerHTML='<button class="btn btn-primary btn-block" data-close>Verstanden</button>';m.classList.remove("hidden");}
$("modal").addEventListener("click",e=>{if(e.target.closest("[data-close]"))$("modal").classList.add("hidden");});
$("rulesHome").onclick=showRules;$("rulesGame").onclick=showRules;
makeNameInputs();
if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));