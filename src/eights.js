import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, EmbedBuilder, ChannelType, PermissionFlagsBits, MessageFlags } from 'discord.js';

const E = { flags: MessageFlags.Ephemeral };
const btn = (id,label,style=ButtonStyle.Secondary) => new ButtonBuilder().setCustomId('eights:'+id).setLabel(label).setStyle(style);
const row = (...items) => new ActionRowBuilder().addComponents(items);
const mention = id => '<@'+id+'>';
const order = [0,1,1,0,0,1];
const requireThat = (ok,msg) => { if(!ok) throw new Error(msg); };
export function setupEights(client,db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS eights_queue(guild TEXT NOT NULL, user TEXT NOT NULL, joined INTEGER NOT NULL, PRIMARY KEY(guild,user));
    CREATE TABLE IF NOT EXISTS eights_matches(id INTEGER PRIMARY KEY AUTOINCREMENT,guild TEXT NOT NULL,state TEXT NOT NULL,data TEXT NOT NULL);
  `);
  const queue = guild => db.prepare('SELECT user FROM eights_queue WHERE guild=? ORDER BY joined,rowid').all(guild).map(r=>r.user);
  const read = (guild,id) => { const r=db.prepare('SELECT * FROM eights_matches WHERE guild=? AND id=?').get(guild,id); return r && {...JSON.parse(r.data),id:r.id,guild:r.guild,state:r.state}; };
  const save = m => db.prepare('UPDATE eights_matches SET state=?,data=? WHERE id=? AND guild=?').run(m.state,JSON.stringify(m),m.id,m.guild);
  const active = guild => db.prepare("SELECT id FROM eights_matches WHERE guild=? AND state NOT IN ('finished','cancelled')").all(guild).map(r=>read(guild,r.id));
  const locks=new Map();
  async function locked(guild,fn) {
    const previous=locks.get(guild)||Promise.resolve();
    const next=previous.catch(()=>{}).then(fn);
    locks.set(guild,next);
    try{return await next;}finally{if(locks.get(guild)===next)locks.delete(guild);}
  }
  const controls=()=>[row(btn('join','Join Queue',ButtonStyle.Success),btn('leave','Leave Queue',ButtonStyle.Danger),btn('hub','Refresh'),btn('rank','8s Rankings'),btn('stats','My 8s Stats'))];
  function hub(guild) {
    const q=queue(guild);
    return {embeds:[new EmbedBuilder().setColor(0x2752ae).setTitle('U18 RANKED 8s').setDescription('4v4 • Individual rankings • Join a voice channel before queuing.').addFields({name:'Queue',value:Math.min(q.length,8)+'/8'},{name:'Players',value:q.slice(0,8).map(mention).join(' ')||'Waiting for players'})],components:controls(),allowedMentions:{parse:[]}};
  }
  function rankings(guild) {
    const stats=new Map();
    for(const r of db.prepare("SELECT id FROM eights_matches WHERE guild=? AND state='finished'").all(guild)){
      const m=read(guild,r.id);
      m.teams.forEach((team,t)=>team.forEach(u=>{const s=stats.get(u)||{user:u,wins:0,losses:0,points:0}; if(t===m.winner){s.wins++;s.points+=3;}else s.losses++;stats.set(u,s);}));
    }
    return [...stats.values()].sort((a,b)=>b.points-a.points||b.wins-a.wins||a.losses-b.losses||a.user.localeCompare(b.user));
  }
  function matchView(m) {
    const e=new EmbedBuilder().setColor(0x2752ae).setTitle('U18 8s • Match #'+m.id).setDescription('Status: **'+m.state.toUpperCase()+'**');
    const components=[];
    const select=(action,users,placeholder)=>row(new StringSelectMenuBuilder().setCustomId('eights:'+action+':'+m.id).setPlaceholder(placeholder).addOptions(users.map(u=>({label:(m.names[u]||u).slice(0,100),value:u}))));
    if(m.state==='voting'){
      e.addFields({name:'Players',value:m.players.map(mention).join(' ')},{name:'Captain votes',value:Object.keys(m.votes).length+'/8'},{name:'Draft VC',value:'<#'+m.draft+'>'});
      components.push(select('vote',m.players,'Vote for a captain'));
    }
    if(m.teams){
      e.addFields(...m.teams.map((t,n)=>({name:'Team '+(n?'B':'A'),value:t.map(mention).join(' ')||'—',inline:true})));
    }
    if(m.state==='drafting'){
      const turn=order[m.pick];e.addFields({name:'Current pick',value:mention(m.teams[turn][0])});
      components.push(select('pick',m.players.filter(u=>!m.teams.flat().includes(u)),'Draft a player'));
    }
    if(m.state==='playing'){
      e.addFields({name:'Voice channels',value:'<#'+m.voice[0]+'> • <#'+m.voice[1]+'>'});
      components.push(row(btn('winA:'+m.id,'Report Team A Win'),btn('winB:'+m.id,'Report Team B Win')));
    }
    if(m.state==='reported'){
      e.addFields({name:'Reported winner',value:'Team '+(m.winner?'B':'A')});
      components.push(row(btn('confirm:'+m.id,'Confirm Result',ButtonStyle.Success),btn('dispute:'+m.id,'Dispute',ButtonStyle.Danger)));
    }
    if(m.state==='disputed') components.push(row(btn('resolveA:'+m.id,'Staff: Team A Won'),btn('resolveB:'+m.id,'Staff: Team B Won')));
    if(!['finished','cancelled'].includes(m.state))components.push(row(btn('cancel:'+m.id,'Staff: Cancel Match',ButtonStyle.Danger)));
    if(m.state==='finished')e.addFields({name:'Winner',value:'Team '+(m.winner?'B':'A')+' • Rankings updated'});
    return {embeds:[e],components,allowedMentions:{parse:[]}};
  }
  async function publish(m,guild) {
    const channel=await guild.channels.fetch(m.text);
    const old=m.message?await channel.messages.fetch(m.message).catch(()=>null):null;
    if(old)await old.edit(matchView(m));else {const msg=await channel.send(matchView(m));m.message=msg.id;save(m);}
  }
  async function voice(guild,m,name,users) {
    const bot= guild.members.me;
    return guild.channels.create({name:'8s-'+m.id+'-'+name,type:ChannelType.GuildVoice,parent:m.parent||undefined,permissionOverwrites:[
      {id:guild.id,deny:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect]},
      {id:bot.id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect,PermissionFlagsBits.ManageChannels,PermissionFlagsBits.MoveMembers]},
      ...users.map(id=>({id,allow:[PermissionFlagsBits.ViewChannel,PermissionFlagsBits.Connect,PermissionFlagsBits.Speak]}))
    ]});
  }
  async function move(guild,users,target) {
    const failed=[];
    for(const u of users){
      try { const member=await guild.members.fetch(u); if(!member.voice.channelId)throw Error('Disconnected'); await member.voice.setChannel(target); }catch{failed.push(u);}
    }
    return failed;
  }
  async function cleanup(guild,m) {
    for(const id of [m.draft,...(m.voice||[])].filter(Boolean)){
      try {const ch=await guild.channels.fetch(id); if(ch && ch.type===ChannelType.GuildVoice)await ch.delete('8s match closed');}catch(e){console.warn('8s cleanup',id,e.message);}
    }
  }
  async function begin(i) {
    const guild=i.guild, ids=queue(guild.id).slice(0,8);
    if(ids.length<8)return;
    const members=await Promise.all(ids.map(u=>guild.members.fetch(u).catch(()=>null)));
    const missing=ids.filter((u,n)=>!members[n]?.voice.channelId);
    if(missing.length){
      for(const u of missing)db.prepare('DELETE FROM eights_queue WHERE guild=? AND user=?').run(guild.id,u);
      await i.followUp({content:'Disconnected players removed from queue: '+missing.map(mention).join(' '),...E});return;
    }
    const m={guild:guild.id,state:'setup',players:ids,names:Object.fromEntries(members.map(x=>[x.id,x.displayName])),votes:{},text:process.env.EIGHTS_CHANNEL_ID||i.channelId,parent:process.env.EIGHTS_CATEGORY_ID||null,voice:[]};
    const target=await guild.channels.fetch(m.text);
    requireThat(target?.isTextBased()&&typeof target.send==='function','Configure a writable 8s text channel.');
    const insert=db.transaction(()=>{m.id=Number(db.prepare('INSERT INTO eights_matches(guild,state,data) VALUES(?,?,?)').run(m.guild,m.state,JSON.stringify(m)).lastInsertRowid);for(const u of ids)db.prepare('DELETE FROM eights_queue WHERE guild=? AND user=?').run(m.guild,u);});
    insert();
    try{
      const ch=await voice(guild,m,'draft',ids);m.draft=ch.id;save(m);
      const failed=await move(guild,ids,ch.id);
      m.state='voting';save(m);await publish(m,guild);
      await target.send({content:ids.map(mention).join(' ')+' • Match #'+m.id+' ready! Draft: <#'+ch.id+'>'+ (failed.length?' • Join manually: '+failed.map(mention).join(' '):''),allowedMentions:{users:ids}});
    }catch(e){m.state='cancelled';save(m);await cleanup(guild,m);for(const u of ids)db.prepare('INSERT OR IGNORE INTO eights_queue VALUES(?,?,?)').run(m.guild,u,Date.now());throw e;}
  }
  async function handle(i){
    if(!i.inGuild()||!(i.isButton()||i.isStringSelectMenu())||!i.customId.startsWith('eights:'))return false;
    const [,action,id]=i.customId.split(':');const guild=i.guild,u=i.user.id;
    await i.deferReply(E);
    await locked(guild.id,async()=>{
      if(action==='hub'){await i.editReply(hub(guild.id));return;}
      if(action==='rank'||action==='stats'){
        const ranks=rankings(guild.id), n=ranks.findIndex(s=>s.user===u), s=ranks[n];
        const description=action==='stats'?(s?'Rank #'+(n+1)+' • '+s.points+' pts • '+s.wins+'W–'+s.losses+'L':'No confirmed 8s results yet.'):(ranks.slice(0,20).map((x,k)=>(k+1)+'. '+mention(x.user)+' — '+x.points+' pts • '+x.wins+'W–'+x.losses+'L').join('\n')||'No confirmed 8s results yet.');
        await i.editReply({embeds:[new EmbedBuilder().setTitle(action==='stats'?'My 8s Stats':'U18 8s Rankings').setDescription(description).setColor(0x2752ae)],allowedMentions:{parse:[]}});return;
      }
      if(action==='join'||action==='leave'){
        if(action==='join'){
          requireThat(!active(guild.id).some(m=>m.players.includes(u)),'You already have an active 8s match.');
          const member=await guild.members.fetch(u);requireThat(member.voice.channelId,'Connect to a voice channel before joining.');
          const perms=guild.members.me.permissions;requireThat(perms.has(PermissionFlagsBits.ManageChannels)&&perms.has(PermissionFlagsBits.MoveMembers),'Bot needs Manage Channels and Move Members.');
          db.prepare('INSERT OR IGNORE INTO eights_queue VALUES(?,?,?)').run(guild.id,u,Date.now());
          await begin(i);
        }else db.prepare('DELETE FROM eights_queue WHERE guild=? AND user=?').run(guild.id,u);
        await i.editReply(hub(guild.id));return;
      }
      const m=read(guild.id,Number(id));requireThat(m,'Match not found.');
      const staff=i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
      const captain=m.teams?.some(t=>t[0]===u);
      if(action==='vote'){
        requireThat(m.state==='voting'&&m.players.includes(u),'Only match players can vote during voting.');
        requireThat(m.players.includes(i.values[0]),'Invalid candidate.');
        m.votes[u]=i.values[0];
        if(Object.keys(m.votes).length===8){
          const votes=x=>Object.values(m.votes).filter(v=>v===x).length;
          const selected=[...m.players].sort((a,b)=>votes(b)-votes(a)||m.players.indexOf(a)-m.players.indexOf(b)).slice(0,2);
          m.teams=selected.map(x=>[x]);m.pick=0;m.state='drafting';
        }
      }else if(action==='pick'){
        requireThat(m.state==='drafting'&&m.teams[order[m.pick]][0]===u,'It is not your draft turn.');
        const pick=i.values[0];requireThat(m.players.includes(pick)&&!m.teams.flat().includes(pick),'Player is unavailable.');
        m.teams[order[m.pick]].push(pick);m.pick++;
        if(m.pick===6){
          m.state='splitting';save(m);
          try{
            for(let t=0;t<2;t++){const ch=await voice(guild,m,t?'team-b':'team-a',m.teams[t]);m.voice.push(ch.id);save(m);}
            const failed=[...await move(guild,m.teams[0],m.voice[0]),...await move(guild,m.teams[1],m.voice[1])];
            m.state='playing';
            if(failed.length)await i.followUp({content:'Players not moved automatically can join their assigned VC manually: '+failed.map(mention).join(' '),...E});
          }catch(e){m.state='cancelled';save(m);await cleanup(guild,m);throw e;}
        }
      }else if(action==='winA'||action==='winB'){
        requireThat(m.state==='playing'&&captain,'Only a match captain may report an active match.');
        m.winner=action==='winA'?0:1;m.reporter=u;m.state='reported';
      }else if(action==='confirm'||action==='dispute'){
        requireThat(m.state==='reported'&&captain&&m.reporter!==u,'The other captain must respond.');
        m.state=action==='confirm'?'finished':'disputed';
      }else if(action==='resolveA'||action==='resolveB'){
        requireThat(staff&&m.state==='disputed','Only staff may resolve a disputed match.');
        m.winner=action==='resolveA'?0:1;m.state='finished';
      }else if(action==='cancel'){
        requireThat(staff&&!['finished','cancelled'].includes(m.state),'Only staff can cancel an open match.');m.state='cancelled';
      }else throw Error('Unknown action.');
      save(m);
      try{await publish(m,guild);}finally{if(['finished','cancelled'].includes(m.state))await cleanup(guild,m);}
      await i.editReply({content:'Updated match #'+m.id+' • '+m.state});
    }).catch(async e=>{console.error('8s:',e);await i.editReply({content:'⚠️ '+String(e.message).slice(0,1500)});});
    return true;
  }
  // Release disconnected waiting players; active matches remain recoverable by staff.\n  client.on('voiceStateUpdate',(before,after)=>{\n    if(before.channelId&&!after.channelId)db.prepare('DELETE FROM eights_queue WHERE guild=? AND user=?').run(after.guild.id,after.id);\n  });\n  return {handle};
}
