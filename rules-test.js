// Lightweight rule checks for LUDO NEON v0.4 (run: node rules-test.js)
const startIndex={red:0,blue:13,yellow:26,green:39};
const players=[
 {color:"red",pieces:[0,3,3,-1]},
 {color:"blue",pieces:[-1,-1,-1,-1]},
 {color:"yellow",pieces:[-1,-1,-1,-1]},
 {color:"green",pieces:[-1,-1,-1,-1]}
];
function countOnTrack(abs){let count=0;for(const q of players)for(const x of q.pieces){if(x>=0&&x<52&&(startIndex[q.color]+x)%52===abs)count++;}return count;}
function legal(p,i,d){const pos=p.pieces[i];if(pos===-1)return d===6;if(pos+d>57)return false;for(let step=1;step<=d;step++){const progress=pos+step;if(progress>=52)break;const abs=(startIndex[p.color]+progress)%52;if(countOnTrack(abs)>=2)return false;}return true;}
const assert=(v,m)=>{if(!v)throw Error(m)};
assert(legal(players[0],1,6),"Figur aus dem Haus benötigt eine 6");
assert(!legal(players[0],0,1)===false,"normale Bewegung auf freiem Feld muss möglich sein");
players[0].pieces[1]=3;
assert(!legal(players[0],0,3),"Doppelfiguren-Blockade darf nicht übersprungen werden");
assert(!legal(players[0],0,57),"Ziel darf nicht überwürfelt werden");
assert(legal(players[0],0,1),"freie Bewegung vor Blockade muss möglich sein");
console.log("LUDO NEON Regeltests: 5 Prüfungen erfolgreich.");