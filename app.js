import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {getAuth,signInAnonymously,signInWithEmailAndPassword,onAuthStateChanged,signOut} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {getDatabase,ref,onValue,set,runTransaction,get,update} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
const $ = id => document.getElementById(id);
const firebaseConfig = window.northPoleFirebaseConfig;
if (!firebaseConfig) {
  $('setup').prepend('暫時無法取得 Firebase 設定，請重新整理。');
  $('teacherLogin').disabled = $('studentLogin').disabled = true;
  throw new Error('Firebase configuration unavailable');
}
const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getDatabase(app);
const symbols=['🎄','🎁','🔔','⭐','🦌','🍪','❄️','🧦','⛄','🛷','🍬','🎅','🧸','🕯️','🎀','🏠'];
const teams = ['red', 'green', 'gold'];
const names = {red: '紅隊', green: '綠隊', gold: '金隊'};
const actionNames = {claim: '占領', attack: '進攻', defend: '防守'};
const actionIcons = {claim: '🚩', attack: '⚔', defend: '🛡'};
const roundChallenges = {
  "1": [
    "頭頂禮物快遞",
    "派一人把球頂在頭上，走到平板操控區，回程也要把球頂回來。球掉了就撿起來繼續走。"
  ],
  "2": [
    "企鵝搬雪球",
    "派一人用膝蓋夾住球，移動到平板操控區，持續夾著球完成操作，回程也要保持夾球。途中掉球可重新夾好繼續。"
  ],
  "3": [
    "聖誕煙囪投球",
    "派一人從指定位置把球投進紙杯，成功後即可出發到平板操控區。沒投中可以撿回重投，直到成功。"
  ],
  "4": [
    "雪橇雙人組",
    "派兩人，每人只能抓紙的一角，把球放在中間，一起運到平板操控區。保持球不掉的情況下完成操作，再一起把球運回來。"
  ],
  "5": [
    "禮物彈跳進站",
    "紙杯橫放，由隊友扶住。另一人從指定位置輕彈球，讓球滾進杯口，成功後即可出發到平板操控區。沒成功可以繼續嘗試。"
  ],
  "6": [
    "雪球電梯",
    "派兩人各用一根食指，從球的兩側夾住，從桌面向下移動到地上，再夾著球向上移動，放回桌上。成功後即可出發到平板操控區。"
  ]
};
const prankInstructions = {
  2: {title: '聖誕老人出巡', description: '每走一步都要 ho!ho!ho! 笑。'},
  4: {title: '單腳跳挑戰', description: '使用單腳跳的方式完成體能挑戰。'},
  6: {title: '頭部寫字暖身', description: '先用頭寫出「我愛資優班」才能出發。'}
};
function drawRoundEvent(round) {
  return prankInstructions[round] || null;
}
function renderRoundChallenge() {
  const challenge = roundChallenges[state.round];
  const prank = prankInstructions[state.round];
  $('roundEvent').classList.toggle('hide', !challenge || state.phase === 'finished');
  $('eventRound').textContent = '第 ' + state.round + ' 輪・' + (prank ? '惡搞指令＋體能事件' : '體能挑戰');
  $('prankBlock').classList.toggle('hide', !prank);
  $('prankTitle').textContent = prank ? '薑餅GPT惡搞指令' : '';
  $('prankDescription').textContent = prank ? prank.title + '：' + prank.description : '';
  $('eventTitle').textContent = challenge?.[0] || '';
  $('eventDescription').textContent = challenge?.[1] || '';
}
const initial=()=>({round:0,phase:'idle',board:Array(16).fill('empty'),event:'',history:[]});
let user=null,role=null,team=null,state=initial(),draft=[],kind='claim';
const isTeacher = () => role === 'teacher';
const boardArray=()=>Array.from({length:16},(_,i)=>state.board?.[i]||'empty');
const gameUrl = 'https://peitt1940-creator.github.io/north-pole-battle/';
let pairing = {};
let listeners = [];
let stopGame = () => {};
let submitting = false;
let ready = false;
let connected = false;

const missions = {
  corners: ['四角守護者', '到最後一回合結束時，占住任意兩個角落。'],
  center: ['北極中心王', '遊戲結束時，中央四格裡有兩格是你們的。'],
  diagonal: ['斜線藝術家', '遊戲結束時，在同一條角落連到角落的斜線上，占住至少三格。'],
  square: ['聖誕包圍網', '遊戲結束時，在同一個 2×2 小方塊裡，占住至少三格。'],
  gifts: ['禮物收藏家', '遊戲結束時，第 2 格的禮物和第 15 格的緞帶都要在你們手上。'],
  border: ['邊境巡邏隊', '遊戲結束時，在同一條棋盤外側邊線上，占住至少三格。'],
  cities: ['雙城守護者', '遊戲結束時，占住兩對相鄰的格子。每對都要靠在一起，兩對之間不能相連。'],
  crossing: ['十字路口', '遊戲結束時，占住中央四格中的一格，再占住跟它相鄰的任意兩格。'],
  shield: ['防禦專家', '六回合裡，有一次真的用盾牌擋下別隊的進攻就算成功。']
};
const localProgress = new Map();

function progressKey(section) {
  return 'north-pole:' + user.uid + ':' + (section === 'rules' ? '' : team + ':') + section;
}

function readProgress(section) {
  const key = progressKey(section);
  if (localProgress.has(key)) return localProgress.get(key);
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function saveProgress(section, value) {
  const key = progressKey(section);
  localProgress.set(key, value);
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

function studentStage() {
  if (!readProgress('rules')) return 'rules';
  if (!ready || !team || !teamMission) return 'draw';
  const mission = readProgress('mission');
  if (mission?.id !== teamMission) return 'draw';
  if (mission.session === (state.session ?? null)) return 'game';
  // Games that already drew missions before this update first get a session in round one.
  if (mission.session === null && state.session && state.round === 1) {
    saveProgress('mission', {id: teamMission, session: state.session});
    return 'game';
  }
  return 'draw';
}

function saveDraft() {
  saveProgress('draft', {round: state.round, session: state.session, moves: draft, kind});
}
let teacherPage = 'control';
let teamMission = null;
let drawnMissions = {};

function renderViews() {
  const teacher = isTeacher();
  const stage = teacher ? null : studentStage();
  const gameVisible = teacher ? teacherPage === 'control' : stage === 'game' && !!teamMission;
  $('logout').classList.toggle('hide', !teacher);
  $('teacherNav').classList.toggle('hide', !teacher);
  $('pairingPanel').classList.toggle('hide', !teacher || teacherPage !== 'pairing');
  $('playPanel').classList.toggle('hide', !gameVisible);
  $('studentIntro').classList.toggle('hide', teacher || gameVisible);
  $('studentRules').classList.toggle('hide', stage !== 'rules');
  $('studentDraw').classList.toggle('hide', stage !== 'draw');
  $('showControl').setAttribute('aria-pressed', String(teacherPage === 'control'));
  $('showPairing').setAttribute('aria-pressed', String(teacherPage === 'pairing'));

  if (!teacher) {
    const mission = missions[teamMission];
    $('missionReveal').className = 'mission-reveal' + (team ? ' ' + team : '');
    $('missionTeam').textContent = team ? names[team] + '的祕密任務' : '還沒加入隊伍';
    $('missionTitle').textContent = mission?.[0] || '等老師抽籤';
    $('missionDescription').textContent = mission?.[1] || (team ? '抽到的那張會出現在這裡。' : '請掃描老師提供的隊伍 QR Code。');
    $('studentMissionReminder').textContent = mission ? mission.join('｜') : '';
    $('enterGame').classList.toggle('hide', !mission);
  }
}

for (const [title, description] of Object.values(missions)) {
  const option = document.createElement('li');
  const heading = document.createElement('strong');
  const detail = document.createElement('p');
  heading.textContent = title;
  detail.textContent = description;
  option.append(heading, detail);
  $('missionOptions').append(option);
}
$('readRules').onclick = () => { saveProgress('rules', true); render(); window.scrollTo(0, 0); };
$('backRules').onclick = () => { saveProgress('rules', false); render(); window.scrollTo(0, 0); };
$('enterGame').onclick = () => {
  if (!ready || !team || !teamMission) return;
  saveProgress('mission', {id: teamMission, session: state.session ?? null});
  render();
  window.scrollTo(0, 0);
};
$('showControl').onclick = () => {
  teacherPage = 'control';
  $('teacherSecrets').open = false;
  renderViews();
};
$('showPairing').onclick = () => { teacherPage = 'pairing'; renderViews(); };

function renderMissionControls() {
  const allDrawn = teams.every(team => missions[drawnMissions[team]]);
  $('drawMissions').disabled = !ready || !connected || allDrawn;
  $('drawStatus').textContent = allDrawn ? '三隊的任務已抽好。' : '開場時，先替三隊一起抽祕密任務。';
  const summary = $('missionSummary');
  summary.replaceChildren();
  for (const team of teams) {
    const row = document.createElement('p');
    const mission = missions[drawnMissions[team]];
    row.textContent = names[team] + '｜' + (mission ? mission.join('：') : '尚未抽籤');
    summary.append(row);
  }
  return allDrawn;
}

function drawMissionSet() {
  const available = Object.keys(missions);
  return Object.fromEntries(teams.map(team => {
    const index = Math.floor(Math.random() * available.length);
    return [team, available.splice(index, 1)[0]];
  }));
}

$('teacherLogin').onclick = async () => {
  const email = $('teacherEmail').value.trim();
  const password = $('teacherPassword').value;
  if (!email || !password) return alert('請輸入教師電子郵件和密碼');
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    alert('教師登入失敗：' + error.message);
  } finally {
    $('teacherPassword').value = '';
  }
};
$('studentLogin').onclick = async () => {
  try { await signInAnonymously(auth); } catch (error) { alert(error.message); }
};
$('logout').onclick = () => signOut(auth).catch(error => alert(error.message));

function showReadError(error) {
  $('connection').textContent = '無法讀取遊戲：' + error.code;
}

function applyState(publicState, submissions) {
  const next = publicState || initial();
  if (!ready || (state.submissions?.[team] && !submissions?.[team]) || next.session !== state.session || next.round !== state.round || next.phase !== state.phase) {
    draft = [];
    kind = 'claim';
    if (role === 'student' && team && next.phase === 'open' && !submissions?.[team]) {
      const saved = readProgress('draft');
      if (saved?.session === next.session && saved.round === next.round) {
        draft = saved.moves;
        kind = saved.kind;
      }
    }
  }
  if (role === 'student' && team && submissions?.[team]) draft = [];
  state = {...next, submissions};
  ready = true;
  render();
}

onAuthStateChanged(auth, async current => {
  listeners.forEach(stop => stop());
  listeners = [];
  stopGame();
  stopGame = () => {};
  user = current;
  team = null;
  state = initial();
  draft = [];
  ready = connected = submitting = false;
  $('setup').classList.remove('hide');
  $('app').classList.add('hide');
  pairing = {};
  teacherPage = 'control';
  teamMission = null;
  drawnMissions = {};
  $('teacherSecrets').open = false;
  $('joinStatus').textContent = '';
  if (!current) return;

  try {
    role = 'student';
    if (!current.isAnonymous) {
      const teacher = await get(ref(db, 'teachers/' + current.uid));
      if (user !== current) return;
      if (teacher.val() !== true) {
        await signOut(auth);
        return alert('這個帳號尚未取得教師權限');
      }
      role = 'teacher';
    }
  } catch (error) {
    if (user !== current) return;
    await signOut(auth);
    return alert('無法驗證教師權限：' + error.message);
  }

  $('setup').classList.add('hide');
  $('app').classList.remove('hide');
  $('teacherPanel').classList.toggle('hide', !isTeacher());
  $('studentPanel').classList.toggle('hide', isTeacher());
  $('identity').textContent = isTeacher() ? '🎅 教師控制台' : '🛷 學生平板';


  if (isTeacher()) {
    listeners.push(onValue(ref(db, 'game'), snapshot => {
      const game = snapshot.val();
      drawnMissions = game?.missions || {};
      applyState(game?.public, game?.submissions);
    }, showReadError));
    listeners.push(onValue(ref(db, 'pairing'), snapshot => {
      pairing = snapshot.val() || {};
      renderPairing();
    }, showReadError));
  } else {
    listeners.push(onValue(ref(db, 'pairing/members/' + current.uid), snapshot => {
      const nextTeam = snapshot.val()?.team || null;
      if (nextTeam === team) return;
      stopGame();
      team = nextTeam;
      teamMission = null;
      ready = false;
      draft = [];
      let publicState, submission;
      let gotPublic = false, gotSubmission = false;
      const renderTeamState = () => {
        if (!gotPublic || !gotSubmission) return;
        const submitted = submission && submission.round === publicState?.round
          && submission.session === publicState?.session;
        applyState(publicState, submitted ? {[team]: submission} : {});
      };
      if (team) {
        const stopPublic = onValue(ref(db, 'game/public'), result => {
          publicState = result.val();
          gotPublic = true;
          renderTeamState();
        }, showReadError);
        const stopSubmission = onValue(ref(db, 'game/submissions/' + team), result => {
          submission = result.val();
          gotSubmission = true;
          renderTeamState();
        }, showReadError);
        const stopMission = onValue(ref(db, 'game/missions/' + team), result => {
          const nextMission = result.val();
          teamMission = missions[nextMission] ? nextMission : null;
          render();
        }, showReadError);
        stopGame = () => { stopPublic(); stopSubmission(); stopMission(); };
      } else {
        stopGame = () => {};
        state = initial();
      }
      render();
    }, showReadError));
    const code = new URLSearchParams(location.hash.slice(1)).get('join');
    if (/^[a-f0-9]{32}$/.test(code || '')) void joinSeat(current, code);
  }
  if (user !== current) return;
  listeners.push(onValue(ref(db, '.info/connected'), snapshot => {
    connected = snapshot.val() === true;
    $('connection').textContent = connected ? '● 已連線' : '○ 連線中斷';
    render();
  }));
  render();
});
function render() {
  if (!user) return;
  renderViews();
  const teacher = isTeacher();
  $('teamBanner').className = 'team-banner ' + (!teacher && team ? 'score-' + team : 'hide');
  $('teamBanner').textContent = !teacher && team ? names[team] : '';
  $('phase').textContent = ({idle:'尚未開始',open:'開放提交',revealed:'本輪已結算',finished:'遊戲結束'})[state.phase] || state.phase;
  $('round').textContent = '第 ' + state.round + ' / 6 輪';
  const board = boardArray();
  const enabled = canChoose();
  $('board').replaceChildren();
  board.forEach((owner, cell) => {
    const move = draft.find(item => item.cell === cell);
    const tile = document.createElement('button');
    tile.className = 'cell ' + (owner === 'empty' ? '' : owner) + (move ? ' picked' : '');
    const ownerName = owner === 'empty' ? '空格' : names[owner];
    tile.innerHTML = '<span class="cell-number">' + (cell + 1) + '</span><span>' + symbols[cell] + '</span><small>' + ownerName + '</small>';
    if (move) {
      const mark = document.createElement('span');
      mark.className = 'move-mark';
      mark.textContent = actionIcons[move.type] + ' ' + actionNames[move.type];
      tile.append(mark);
    }
    tile.setAttribute('aria-label', '第 ' + (cell + 1) + ' 格，' + ownerName + (move ? '，已選' + actionNames[move.type] + '，再按取消' : ''));
    if (!teacher) {
      tile.disabled = !enabled;
      tile.setAttribute('aria-pressed', String(!!move));
      tile.onclick = () => choose(cell);
    }
    $('board').append(tile);
  });
  renderScores(board);
  renderRevealedMoves();
  renderRoundChallenge();
  $('history').textContent = (state.history || []).map(item => `第 ${item.round} 輪：${item.summary}`).join('\n');

  if (teacher) {
    if (state.phase === 'finished' && !state.results && ready && connected) {
      void updateGame(game => {
        if (game?.public?.phase !== 'finished' || game.public.results) return;
        return {...game, public: {...game.public, results: calculateResults(game.public, game.missions)}};
      });
    }
    const allDrawn = renderMissionControls();
    $('submissions').innerHTML = teams.map(t => `<div>${names[t]}：${state.submissions?.[t] ? '🔒 已送出' : '⏳ 未送出'}</div>`).join('');
    $('start').disabled = !allDrawn || !ready || !connected || state.phase === 'open' || state.round >= 6;
    const allSubmitted = teams.every(t => state.submissions?.[t]);
    $('resolve').disabled = !ready || !connected || state.phase !== 'open';
    $('resolve').textContent = state.phase !== 'open' || allSubmitted ? '公布並結算' :
      state.round >= 6 ? '強制結算並結束' : '強制結算並進入下一回合';
  } else {
    const submitted = !!state.submissions?.[team];
    $('teamStatus').textContent = submitted ? '🔒 已送出，等老師揭曉' : enabled ? '跟隊友商量後，選兩個行動' : '等待老師開啟回合';
    for (const button of document.querySelectorAll('[data-action]')) {
      const selected = button.dataset.action === kind;
      button.disabled = !enabled;
      button.setAttribute('aria-pressed', String(selected));
    }
    $('selection').textContent = '目前選擇：' + actionNames[kind] + '。點棋盤選格，再點同一格就能取消。';
    $('submit').disabled = !enabled || draft.length !== 2;
    $('pending').textContent = draft.map(move => actionNames[move.type] + ' 第 ' + (move.cell + 1) + ' 格').join('／');
  }
}

function renderRevealedMoves() {
  const list = $('revealedMoves');
  list.replaceChildren();
  const revealedRound = teams.map(t => state.revealed?.[t]?.round).find(Number.isInteger);
  $('actionsRound').textContent = revealedRound ? '第 ' + revealedRound + ' 輪的行動' : '各隊行動';
  if (!revealedRound) {
    const empty = document.createElement('p');
    empty.textContent = '等老師揭曉後，各隊的行動會顯示在這裡。';
    list.append(empty);
    return;
  }
  for (const t of teams) {
    const row = document.createElement('p');
    const label = document.createElement('strong');
    label.className = 'action-team score-' + t;
    label.textContent = names[t];
    const moves = state.revealed?.[t]?.moves || [];
    row.append(label, ' ' + (moves.map(move => actionIcons[move.type] + ' ' + actionNames[move.type] + '第 ' + (move.cell + 1) + ' 格').join('、') || '沒有行動'));
    list.append(row);
  }
}

function canChoose() {
  return role === 'student' && studentStage() === 'game' && !!teamMission && ready && connected && !submitting &&
    !!team && state.phase === 'open' && !state.submissions?.[team];
}

function choose(cell) {
  if (!canChoose()) return;
  const selected = draft.findIndex(move => move.cell === cell);
  if (selected >= 0) {
    draft.splice(selected, 1);
    saveDraft();
    render();
    return;
  }
  if (draft.length >= 2) return alert('已經選好兩格。要改的話，再點一次想取消的格子。');
  const owner = boardArray()[cell];
  if (kind === 'claim' && owner !== 'empty') return alert('占領只能選空格');
  if (kind === 'attack' && (owner === 'empty' || owner === team)) return alert('進攻只能選敵方格');
  if (kind === 'defend' && owner !== team) return alert('防守只能選自己的格');
  draft.push({type: kind, cell});
  saveDraft();
  render();
}
for (const button of document.querySelectorAll('[data-action]')) {
  button.onclick = () => {
    if (!canChoose()) return;
    kind = button.dataset.action;
    saveDraft();
    render();
  };
}
$('submit').onclick = async () => {
  if (!canChoose() || draft.length !== 2) return;
  submitting = true;
  render();
  const {round, session} = state;
  try {
    await set(ref(db, 'game/submissions/' + team), {round, session, moves: draft.map(move => ({...move}))});
  } catch (error) {
    alert('提交未完成，請確認回合及連線狀態：' + error.message);
  } finally {
    submitting = false;
    render();
  }
};

async function joinSeat(current, code) {
  const status = $('joinStatus');
  status.textContent = '正在加入隊伍…';
  try {
    const invitation = (await get(ref(db, 'pairing/invites/' + code))).val();
    if (user !== current) return;
    if (!teams.includes(invitation?.team)) throw new Error('Invalid invitation');
    await update(ref(db), {
      ['pairing/invites/' + code + '/uid']: current.uid,
      ['pairing/members/' + current.uid]: {team: invitation.team, code}
    });
    if (user !== current) return;
    status.textContent = '已加入' + names[invitation.team];
    history.replaceState(null, '', location.pathname + location.search);
  } catch {
    if (user !== current) return;
    status.textContent = '無法加入。請確認連結正確、該隊尚未綁定，且本機未加入其他隊伍。';
  }
}

function renderPairing() {
  const container = $('teamInvites');
  container.replaceChildren();
  $('createInvites').hidden = teams.every(team => pairing.codes?.[team]);
  for (const team of teams) {
    const code = pairing.codes?.[team];
    if (!code) continue;
    const uid = pairing.invites?.[code]?.uid;
    const card = document.createElement('section');
    card.className = 'invite';
    const title = document.createElement('h4');
    title.textContent = names[team] + '｜' + (uid ? '已綁定平板' : '等待平板加入');
    const link = document.createElement('a');
    link.href = gameUrl + '#join=' + code;
    link.textContent = '隊伍專屬連結';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const qr = document.createElement('div');
    const image = window.qrcode(0, 'M');
    image.addData(link.href);
    image.make();
    qr.innerHTML = image.createSvgTag(5, 20);
    qr.setAttribute('aria-label', names[team] + '配對 QR Code');
    const copy = document.createElement('button');
    copy.textContent = '複製連結';
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(link.href);
        copy.textContent = '已複製';
      } catch {
        alert('請長按隊伍專屬連結並選擇複製');
      }
    };
    const release = document.createElement('button');
    release.textContent = '解除綁定';
    release.disabled = !uid;
    release.onclick = () => releaseSeat(code, uid);
    card.append(title, qr, link, copy, release);
    container.append(card);
  }
}

$('createInvites').onclick = async () => {
  if (!connected) return alert('請等候連線恢復');
  const newCodes = Object.fromEntries(teams.map(team => [team, crypto.randomUUID().replaceAll('-', '')]));
  try {
    await runTransaction(ref(db, 'pairing'), current => {
      const next = {codes: {...current?.codes}, invites: {...current?.invites}, members: {...current?.members}};
      for (const team of teams) {
        if (next.codes[team]) continue;
        const code = newCodes[team];
        next.codes[team] = code;
        next.invites[code] = {team};
      }
      return next;
    }, {applyLocally: false});
  } catch (error) { alert(error.message); }
};

async function releaseSeat(code, uid) {
  if (!connected) return alert('請等候連線恢復');
  if (!confirm('解除後，另一台平板可用同一張 QR Code 接手。已封存指令會保留。')) return;
  try {
    const result = await runTransaction(ref(db, 'pairing'), current => {
      const invite = current?.invites?.[code];
      if (invite?.uid !== uid || current?.members?.[uid]?.code !== code) return;
      delete invite.uid;
      delete current.members[uid];
      return current;
    }, {applyLocally: false});
    if (!result.committed) alert('綁定已變更，請重新確認');
  } catch (error) { alert(error.message); }
}

async function updateGame(transform) {
  if (!isTeacher() || !connected || !ready) return;
  try {
    const result = await runTransaction(ref(db, 'game'), transform, {applyLocally: false});
    if (!result.committed) alert('回合狀態已變更，請重新確認');
  } catch (error) { alert(error.message); }
}

$('drawMissions').onclick = () => {
  const chosen = drawMissionSet();
  const session = crypto.randomUUID();
  return updateGame(game => {
    if (game?.missions) return;
    const current = game?.public || initial();
    return {...game, missions: chosen, public: {...current, session: current.session || session}};
  });
};

$('start').onclick = () => {
  const {round, session} = state;
  const newSession = crypto.randomUUID();
  const event = drawRoundEvent(round + 1);
  return updateGame(game => {
    const current = game?.public || initial();
    if (!game?.missions || current.round !== round || current.session !== session || current.phase === 'open' || current.round >= 6) return;
    return {missions: game.missions, public: {...current, session: current.session || newSession, round: current.round + 1, phase:'open', event}};
  });
};

function adjacentCells(cell) {
  const row = Math.floor(cell / 4), column = cell % 4;
  return [row > 0 ? cell - 4 : null, row < 3 ? cell + 4 : null,
    column > 0 ? cell - 1 : null, column < 3 ? cell + 1 : null].filter(Number.isInteger);
}

function missionComplete(id, board, owner, defended) {
  const owns = cell => board[cell] === owner;
  const count = cells => cells.filter(owns).length;
  switch (id) {
    case 'corners': return count([0, 3, 12, 15]) >= 2;
    case 'center': return count([5, 6, 9, 10]) >= 2;
    case 'diagonal': return count([0, 5, 10, 15]) >= 3 || count([3, 6, 9, 12]) >= 3;
    case 'square':
      return Array.from({length: 9}, (_, index) => {
        const cell = Math.floor(index / 3) * 4 + index % 3;
        return count([cell, cell + 1, cell + 4, cell + 5]) >= 3;
      }).some(Boolean);
    case 'gifts': return owns(1) && owns(14);
    case 'border': return [[0, 1, 2, 3], [12, 13, 14, 15], [0, 4, 8, 12], [3, 7, 11, 15]].some(cells => count(cells) >= 3);
    case 'cities': {
      const pairs = [];
      for (let cell = 0; cell < 16; cell++) {
        if (!owns(cell)) continue;
        for (const neighbor of adjacentCells(cell)) {
          if (neighbor > cell && owns(neighbor)) pairs.push([cell, neighbor]);
        }
      }
      return pairs.some(first => pairs.some(second => first.every(cell =>
        second.every(other => cell !== other && !adjacentCells(cell).includes(other)))));
    }
    case 'crossing': return [5, 6, 9, 10].some(cell => owns(cell) && count(adjacentCells(cell)) >= 2);
    case 'shield': return defended;
    default: return false;
  }
}

function calculateResults(publicState, missionSet) {
  const board = Array.from({length: 16}, (_, cell) => publicState.board?.[cell] || 'empty');
  const lines = [];
  for (let index = 0; index < 4; index++) {
    lines.push([index * 4, index * 4 + 1, index * 4 + 2, index * 4 + 3]);
    lines.push([index, index + 4, index + 8, index + 12]);
  }
  lines.push([0, 5, 10, 15], [3, 6, 9, 12]);
  const history = publicState.history || [];
  const defenseIncomplete = history.some(item => !Object.prototype.hasOwnProperty.call(item, 'defended'));
  const scores = teams.map(owner => {
    const cells = board.filter(value => value === owner).length;
    const completeLines = lines.filter(line => line.every(cell => board[cell] === owner));
    const defended = history.some(item => item.defended?.[owner] === true);
    const missionId = missionSet?.[owner] || '';
    const completed = missionComplete(missionId, board, owner, defended);
    const linePoints = completeLines.length * 2;
    const missionPoints = completed ? 2 : 0;
    const defensePoints = defended ? 1 : 0;
    return {team: owner, cells, completeLines, linePoints, missionId, completed,
      missionPoints, defensePoints, defenseIncomplete,
      total: cells + linePoints + missionPoints + defensePoints};
  }).sort((left, right) => right.total - left.total);
  let previousTotal, rank;
  return scores.map((score, index) => {
    if (score.total !== previousTotal) rank = index + 1;
    previousTotal = score.total;
    return {...score, rank};
  });
}

let scoreViewKey = '';
function renderScores(board) {
  const results = state.phase === 'finished' ? state.results : null;
  const key = JSON.stringify([state.session, state.phase, results || board]);
  if (key === scoreViewKey) return;
  scoreViewKey = key;
  const container = $('score');
  container.replaceChildren();
  $('scoreTitle').textContent = state.phase === 'finished' ? '🏆 最終排名' : '🏆 即時戰況';
  if (!results) {
    for (const owner of teams) {
      const row = document.createElement('p');
      row.className = 'score-' + owner;
      row.textContent = names[owner] + '：' + board.filter(value => value === owner).length + ' 格';
      container.append(row);
    }
    return;
  }
  for (const score of results) {
    const section = document.createElement('section');
    section.className = 'final-score';
    const heading = document.createElement('p');
    heading.className = 'score-' + score.team;
    heading.textContent = '第 ' + score.rank + ' 名 ' + names[score.team] + '　' + score.total + ' 星';
    const details = document.createElement('details');
    details.open = true;
    const summary = document.createElement('summary');
    summary.textContent = '隊伍目標與計分明細';
    details.append(summary);
    const mission = missions[score.missionId];
    const rows = [
      '目標：' + (mission ? mission.join('。') : '未抽任務'),
      '任務結果：' + (score.completed ? '完成' : '未完成'),
      '占領 ' + score.cells + ' 格，' + score.cells + ' 星',
      '完整四連線 ' + (score.completeLines || []).length + ' 條，' + score.linePoints + ' 星',
      '祕密任務，' + score.missionPoints + ' 星',
      '成功防守獎勵，' + score.defensePoints + ' 星（最多 1 星）'
    ];
    if (score.defenseIncomplete) rows.push('舊版回合缺少防守紀錄，防守相關分數請老師補核。');
    for (const value of rows) {
      const row = document.createElement('p');
      row.textContent = value;
      details.append(row);
    }
    section.append(heading, details);
    container.append(section);
  }
}

function settle(old) {
  const startBoard = Array.from({length: 16}, (_, cell) => old.board?.[cell] || 'empty');
  const board = [...startBoard];
  const submissions = old.submissions || {};
  const moves = teams.flatMap(owner => (submissions[owner]?.moves || []).map(move => ({...move, team: owner})));
  const shields = new Set(moves.filter(move => move.type === 'defend' && startBoard[move.cell] === move.team).map(move => move.cell));
  const defended = Object.fromEntries(teams.map(owner => [owner, false]));
  for (const move of moves.filter(move => move.type === 'attack')) {
    if (startBoard[move.cell] === 'empty' || startBoard[move.cell] === move.team) continue;
    if (shields.has(move.cell)) {
      shields.delete(move.cell);
      defended[startBoard[move.cell]] = true;
    } else {
      board[move.cell] = 'empty';
    }
  }
  const claims = {};
  for (const move of moves.filter(move => move.type === 'claim')) {
    (claims[move.cell] ??= []).push(move.team);
  }
  for (const [cell, claimants] of Object.entries(claims)) {
    if (startBoard[cell] === 'empty' && claimants.length === 1) board[cell] = claimants[0];
  }
  const summary = teams.map(owner => names[owner] + ' ' + board.filter(value => value === owner).length + '格').join('，');
  return {...old, board, phase: old.round >= 6 ? 'finished' : 'revealed',
    history: [...(old.history || []), {round: old.round, summary, defended}], submissions: null};
}

$('resolve').onclick = () => {
  if (!ready || !connected || state.phase !== 'open') return;
  const {round, session} = state;
  const missing = teams.filter(t => !state.submissions?.[t]);
  const force = missing.length > 0;
  if (force && !confirm(missing.map(t => names[t]).join('、') +
    '尚未送出，未送出的隊伍本輪視為沒有行動。確定要結算並' +
    (round >= 6 ? '結束遊戲' : '進入下一回合') + '嗎？')) return;

  const advance = force && round < 6;
  const event = advance ? drawRoundEvent(round + 1) : null;
  return updateGame(game => {
    const current = game?.public;
    if (current?.session !== session || current?.round !== round || current?.phase !== 'open') return;
    const submissions = {};
    for (const t of teams) {
      const entry = game.submissions?.[t];
      if (entry && entry.session === session && entry.round === round) submissions[t] = entry;
      else if (!force) return;
    }

    const {submissions: discarded, ...result} = settle({...current, submissions});
    const revealed = Object.fromEntries(teams.map(t => [t, submissions[t] || {round}]));
    if (result.phase === 'finished') result.results = calculateResults(result, game.missions);
    const next = advance ? {...result, round: round + 1, phase: 'open', event} : result;
    return {missions: game.missions, public: {...next, revealed}};
  });
};

$('reset').onclick = () => {
  if (!confirm('確定重設全部六回合棋盤、祕密任務和紀錄？平板配對會保留。')) return;
  const session = crypto.randomUUID();
  return updateGame(() => ({public: {...initial(), session}}));
};
