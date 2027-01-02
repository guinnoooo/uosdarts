// Career mode's content: who you are, who everyone else is, what happens to
// you, and what the society does. Plain data, with the numbers each thing
// changes, so it's easy to read through and edit. The rules that use it are
// in career/engine.js and career/life.js.
//
// In text, {name} is the person the event is about, {captain} a captain,
// {team} your UDUK team, {franny} your Franny team, {job} where you work and
// {uni} an away uni.

// ------------------------------------------------------------ you

// Your personality: one, picked when you start. Multipliers are on the gain
// named; 1 is normal.
export const TRAITS = {
  grinder: { name: 'Grinder', text: 'You live on the practice board. Practice counts 20% more, socials do 25% less for your social standing.', practice: 1.2, social: 0.75 },
  butterfly: { name: 'Socialiser', text: 'You know everyone. Socials do 30% more for your social standing, bonds grow 25% faster, practice counts 10% less.', social: 1.3, bond: 1.25, practice: 0.9 },
  biggame: { name: 'Big Game Player', text: 'You save it for the big nights: +5 average in majors, cup games, Dartsity and the Dartsity Qualifiers.', big: 5 },
  clutch: { name: 'Clutch Finisher', text: 'Better on the doubles than the trebles: +3% checkout rate, −1 average.', dbl: 0.03, avg: -1 },
  party: { name: 'Big Drinker', text: 'Pints help 25% more, socials lift your mood 50% more, but each social costs 1 more to your academics.', pints: 1.25, socialMood: 1.5, socialAcad: -1 },
  bookworm: { name: 'Nerd', text: 'Studying counts 30% more and academics slip 0.5 less a week, but socials do 20% less for your social standing.', study: 1.3, acadDecay: -0.5, social: 0.8 },
  steady: { name: 'Composed Player', text: 'Any negative effects of mood on your game are halved, and you only fall into a rut below 15 mood.', moodForm: 0.5, rut: 15 },
  showoff: { name: 'Momentum Player', text: 'Wins do 50% more for your form, but defeats hit your mood 50% harder.', formWin: 1.5, lossMood: 1.5 },
};

// Your course: how fast academics slip each week in term, and how much a
// study day counts.
export const COURSES = {
  socsci: { name: 'Social Science', decay: 1.8, study: 1.1 },
  history: { name: 'History', decay: 2, study: 1 },
  civil: { name: 'Civil Engineering', decay: 2.3, study: 1 },
  maths: { name: 'Mathematics', decay: 2.5, study: 0.95 },
  medicine: { name: 'Medicine and Dentistry', decay: 2.8, study: 0.9 },
};

// Dart weights: a lighter dart for scoring, heavier for the doubles. The
// numbers are added to your scoring and finishing stats.
export const WEIGHTS = {
  18: { name: '18g', scoring: 2, finishing: -2 },
  22: { name: '22g', scoring: 0, finishing: 0 },
  24: { name: '24g', scoring: -1, finishing: 1 },
  26: { name: '26g', scoring: -2, finishing: 2 },
};
export const BRANDS = ['Target', 'Winmau', 'Red Dragon', 'Harrows', 'Unicorn', 'Mission', 'Cosmo', 'Shot'];

// ------------------------------------------------------------ everyone else

// Each player gets a personality, the same every career. It changes how
// likely they are to say yes when you ask them along (added to the chance)
// and how fast a bond with them grows, and gives them their voice.
//   yes / no: answering an invite
//   beat: after you beat them. lost: after they beat you.
//   win / loss: as your partner or teammate
export const PEOPLE = {
  joker: {
    name: 'Joker', practice: 0, study: -0.1, social: 0.05, bond: 1.1,
    yes: ['Go on then, but only so I can drink.', 'Practicing for once can\'t hurt'],
    no: ['I\'ve quit darts', 'As if, I\'m fucking cack'],
    beat: ['I let you have that one.', 'Enjoy it while it lasts.'],
    lost: ['Christ you are shite.', 'How have you lost to me.'],
    win: ['Carried you, obviously.', 'We should go pro.'],
    loss: ['Last time I play with you that.', 'At least we don\'t have to play darts anymore.'],
  },
  grafter: {
    name: 'Grafter', practice: 0.15, study: 0.05, social: -0.05, bond: 1,
    yes: ['I\'m there.', 'Yes.'],
    no: ['Can\'t tonight, I\'m on the board at home.', 'Not today, I\'ve got a routine I\'m sticking to.'],
    beat: ['Fair play. Back to the board for me.', 'You earned that. I\'ll be better next time.'],
    lost: ['Keep at it. The practice is showing.', 'Good game. Work on the finishing.'],
    win: ['That\'s the work paying off.', 'Good darts mate.'],
    loss: ['We go again next week.', 'Not our night. Practice on Tuesday?'],
  },
  party: {
    name: 'Party', practice: -0.1, study: -0.15, social: 0.2, bond: 1.2,
    yes: ['Only if we go for one after.', 'Yes! Beehive?'],
    no: ['I\'m still recovering from Wednesday.', 'Can\'t, going out.'],
    beat: ['Pint on me then.', 'Get us a pint for that.'],
    lost: ['Drinks are on you for losing.', 'Don\'t worry, who\'s arsed about darts anyways.'],
    win: ['Beer?', 'Calls for a pint.'],
    loss: ['At least the bar\'s still open.', 'Forget it, pint?'],
  },
  quiet: {
    name: 'Quiet one', practice: 0.05, study: 0.1, social: -0.1, bond: 0.9,
    yes: ['Alright.', 'Yeah, that\'d be nice.'],
    no: ['Maybe another time.', 'I\'m alright tonight, thanks.'],
    beat: ['Well played.', 'Good game.'],
    lost: ['Good game.', 'Thanks for the game.'],
    win: ['Nice one.', 'Good darts.'],
    loss: ['Next time.', 'Oh well.'],
  },
  competitive: {
    name: 'Competitive', practice: 0.05, study: 0, social: 0, bond: 0.9, rival: true,
    yes: ['Best of 13 sets or?', 'Yes. Loser buys.'],
    no: ['I stick to my own practice.', 'Busy.'],
    beat: ['That won\'t happen again.', 'Lucky. We both know it.'],
    lost: ['Told you.', 'Better luck next time.'],
    win: ['Too good.', 'That\'s how it\'s done.'],
    loss: ['That was on you.', 'We should have won that.'],
  },
  kind: {
    name: 'Kind', practice: 0.05, study: 0.05, social: 0.1, bond: 1.2,
    yes: ['Of course! When?', 'I\'d love to.'],
    no: ['Sorry, I can\'t tonight. Another day?', 'I\'ve got plans, but ask me again later!'],
    beat: ['Well deserved, you played class.', 'That was great darts.'],
    lost: ['You\'ll get me next time.', 'Don\'t be hard on yourself.'],
    win: ['Lovely arrows, well done.', 'We make a good team.'],
    loss: ['Played well there mate.', 'Proud of that anyway.'],
  },
  keen: {
    name: 'Keen bean', practice: 0.15, study: 0, social: 0.1, bond: 1.15,
    yes: ['YES. I\'ll be there early!', 'Absolutely!'],
    no: ['Argh, I can\'t! Next time for sure.', 'I really want to but I\'ve got a lab.'],
    beat: ['Mate you\'re class!', 'Wish I was as good as you.'],
    lost: ['I can\'t believe I won!', 'No idea how I\'ve won that!'],
    win: ['Thanks for carrying me!', 'Best team ever.'],
    loss: ['We\'ll sort it next time!', 'I\'ll practice all week.'],
  },
  perfectionist: {
    name: 'Perfectionist', practice: 0.1, study: 0.15, social: -0.05, bond: 0.95,
    yes: ['Yes, but serious practice.', 'Fine. Structured session though.'],
    no: ['I need to work on my game alone.', 'Not tonight, my grip is off.'],
    beat: ['My rhythm was wrong. Well played though.', 'I need to fix my release.'],
    lost: ['You\'re snatching. Just so you know.', 'Good game. You rush your doubles though.'],
    win: ['Acceptable.', 'We can do better, but fine.'],
    loss: ['Unacceptable.', 'Inexcusable.'],
  },
};
export const PEOPLE_KEYS = Object.keys(PEOPLE);

// ------------------------------------------------------------ the inbox

// Things that happen. Each week up to two eligible events arrive, never the
// same one twice in a year. `when` says when one can happen; `who` is who
// it's about: captain, teammate (someone in your UDUK or Franny squad),
// friend (someone you get on with), anyone, rival, bestie, fresher or none.
// Choices change things straight away:
//   mood, social, academics, money, scoring, finishing, form: added
//   bond: added to your bond with {name}; caps: added to every captain
//   buff: added to your average for the rest of the week
//   skip: 'social' skips this Wednesday's social
//   energy: added to your energy (see ENERGY in engine.js)
// `always` puts an event in the inbox whenever it can happen (once a year).
export const EVENTS = [
  { id: 'fair', when: s => s.year === 1 && s.week === 1, who: 'captain', text: 'You see the Darts Society stall at the Freshers\' Fair. {name} hands you a flyer and points at the board they\'ve set up.', choices: [
    { label: 'Sign up and have a throw', fx: { social: 3, bond: 4, mood: 2, energy: -3 } },
    { label: 'Take a flyer and keep walking', fx: {} }] },
  { id: 'flu', when: s => s.year === 1 && s.week >= 2 && s.week <= 4, who: 'none', text: 'Freshers\' flu. Everything aches.', choices: [
    { label: 'Stay in bed and rest', fx: { mood: -2, buff: -1, energy: 10, academics: -2 } },
    { label: 'Soldier on', fx: { mood: -4, buff: -2, social: 1, energy: -10 } }] },
  { id: 'homesick', when: s => s.year === 1 && s.week >= 3 && s.week <= 8, who: 'none', text: 'You\'ve been missing home this week.', choices: [
    { label: 'Ring home', fx: { mood: 4 } },
    { label: 'Go to the social and take your mind off it', fx: { social: 2, mood: 2, energy: -5 } }] },
  { id: 'exams', when: s => s.week >= 27 && s.week <= 29 && s.student, who: 'friend', text: '{name} wants a few at Beehive tonight. Exams are days away.', choices: [
    { label: 'Few beers can\'t hurt', fx: { bond: 6, mood: 3, academics: -4, energy: -8 } },
    { label: 'Stay in and revise', fx: { academics: 3, bond: -2 } }] },
  { id: 'flights', when: s => !s.kit.flights, who: 'none', text: 'Your last stem snaps in the warm-up before Monday\'s PC.', choices: [
    { label: 'Buy a spare set from a mate (£4)', fx: { money: -4 } },
    { label: 'Just play on as is', fx: { buff: -1.5 } }] },
  { id: 'hangover', when: s => s.wentOut, who: 'none', text: 'You wake up on Thursday with a very sore head.', choices: [
    { label: 'Chug some water and go back to bed', fx: { mood: -2, energy: 5 } },
    { label: 'Hair of the dog (£4)', fx: { money: -4, mood: 2, buff: -1, energy: -5 } }] },
  { id: 'extension', when: s => s.student && s.week >= 5 && s.week <= 24, who: 'none', text: 'Your lecturer will give you an extension if you come to office hours on Wednesday evening, the same time as the social.', choices: [
    { label: 'Go to office hours', fx: { academics: 5, skip: 'social', energy: -5 } },
    { label: 'Skip it and go out', fx: { academics: -2, mood: 1 } }] },
  { id: 'deadline', when: s => s.student && s.week >= 6 && s.week <= 25 && s.stats.academics < 60, who: 'none', text: 'There\'s a deadline on Friday and you haven\'t started.', choices: [
    { label: 'Pull an all-nighter', fx: { academics: 6, mood: -4, buff: -1, energy: -20 } },
    { label: 'Ask for more time', fx: { academics: 2, mood: -1 } },
    { label: 'Ignore it', fx: { academics: -5, mood: 1 } }] },
  { id: 'studygroup', when: s => s.student && s.week >= 4 && s.week <= 27, who: 'friend', text: '{name} asks if you want to join their study group.', choices: [
    { label: 'Join in', fx: { academics: 4, bond: 4, mood: -1, energy: -8 } },
    { label: 'No thanks', fx: { bond: -1 } }] },
  { id: 'taxi', when: s => !!s.uduk, who: 'teammate', text: '{name} is skint and asks to borrow £10 for the train to the away match.', choices: [
    { label: 'Lend it', fx: { money: -10, bond: 6 } },
    { label: 'Say no', fx: { bond: -3 } }] },
  { id: 'flatboard', when: s => true, who: 'friend', text: '{name} has a board up at their gaff and they fancy a chuck. Go down?', choices: [
    { label: 'I\'m on my way', fx: { scoring: 0.3, bond: 4, mood: 1, energy: -10 } },
    { label: 'Not tonight', fx: { bond: -1 } }] },
  { id: 'trash', when: s => !!s.rival, who: 'rival', text: '{name} has been telling everyone you only beat them last time because they had an off night.', choices: [
    { label: 'Laugh it off', fx: { mood: 1 } },
    { label: 'Nibble hard in main chat', fx: { form: 1, bond: -3, buff: 1, energy: -3 } }] },
  { id: 'birthday', when: s => !!s.bestie, who: 'bestie', text: 'It\'s {name}\'s birthday and everyone\'s out.', choices: [
    { label: 'Go all out (£15)', fx: { money: -15, mood: 5, bond: 8, academics: -2, energy: -15 } },
    { label: 'Pop in for one (£4)', fx: { money: -4, bond: 3, energy: -4 } },
    { label: 'Stay in and study', fx: { bond: -5, academics: 3, energy: -8 } }] },
  { id: 'shift', when: s => !!s.job, who: 'none', text: '{job} are short-staffed and offer you an extra shift.', choices: [
    { label: 'Take it', fx: { money: 'pay', mood: -2, energy: -15 } },
    { label: 'Turn it down', fx: {} }] },
  { id: 'shirts', when: s => s.week >= 3 && s.week <= 12 && !s.flags?.shirt, who: 'captain', text: 'The society shirts are in: £25 with your name on the back.', choices: [
    { label: 'Get one', fx: { money: -25, social: 4, mood: 2, flag: 'shirt' } },
    { label: 'Not this year', fx: {} }] },
  { id: 'praise', when: s => s.form >= 2, who: 'captain', text: '{name} says they\'ve been watching you lately and they like what they see.', choices: [
    { label: 'Thanks', fx: { form: 1, bond: 2, mood: 2 } }] },
  { id: 'short', when: s => !!s.uduk, who: 'captain', text: 'Word is {name} is struggling for players this week.', choices: [
    { label: 'Let them know you\'re available', fx: { bond: 4, energy: -6 } },
    { label: 'Keep your head down', fx: {} }] },
  { id: 'party', when: s => true, who: 'none', text: 'Your flatmates are throwing a party on a Sunday night.', choices: [
    { label: 'Join in', fx: { mood: 4, buff: -1.5, energy: -10 } },
    { label: 'Earplugs and an early night', fx: { mood: -1, buff: 0.5, energy: 5 } }] },
  { id: 'mentor', when: s => s.year >= 2, who: 'fresher', text: 'A fresher, {name}, asks if you\'ll give them some practice advice.', choices: [
    { label: 'Show them', fx: { bond: 6, finishing: 0.2, mood: 2, energy: -8 } },
    { label: 'Too busy', fx: { bond: -2 } }] },
  { id: 'hotstreak', when: s => Math.random() < 0.5, who: 'none', text: 'You hit three 180s in practice at the Uni Arms. Something\'s clicking.', choices: [
    { label: 'Class', fx: { form: 1, mood: 3 } }] },
  { id: 'wallet', when: s => s.wentOut, who: 'none', text: 'You\'ve lost your wallet somewhere between the social and home.', choices: [
    { label: 'Cancel the cards and carry on', fx: { money: -15, mood: -3 } }] },
  { id: 'raffle', when: s => s.week >= 4, who: 'captain', text: '{name} asks you to help run a football card at the next PC.', choices: [
    { label: 'Happy to', fx: { bond: 6, social: 2, energy: -10 } },
    { label: 'Make an excuse', fx: { bond: -2 } }] },
  { id: 'coach', when: s => !!s.uduk, who: 'none', text: 'UDUK is away at {uni} this week. Train drink of choice?', choices: [
    { label: 'Cider', fx: { buff: 1 } },
    { label: 'Lager', fx: { buff: 0.5, social: 2 } },
    { label: 'Lambrini', fx: { social: 5 } }] },
  { id: 'chopmaster', when: s => onBreakWeek(s.week), who: 'none', always: true, text: 'Sam Wilkins is running Chopmaster over Christmas. Are you in?', choices: [
    { label: 'I\'m in', fx: { money: -8, mood: 4, social: 3, academics: -4, buff: -1, energy: -10 } },
    { label: 'I\'ll watch', fx: { social: -1 } }] },
  { id: 'neglect', when: s => !!s.bestie && (s.skipped || 0) >= 2, who: 'bestie', text: '{name} says they\'ve barely seen you lately.', choices: [
    { label: 'Make plans', fx: { bond: 5, mood: 2, energy: -6, money: -5 } },
    { label: 'Say you\'ve been busy', fx: { bond: -6 } }] },
  { id: 'lowmood', when: s => s.stats.mood < 30, who: 'friend', text: '{name} has noticed you\'ve been quiet and asks if you\'re alright.', choices: [
    { label: 'Talk it through', fx: { mood: 8, bond: 5 } },
    { label: 'Say you\'re fine', fx: { mood: 1 } }] },
  { id: 'celebrate', when: s => s.wonLast, who: 'captain', text: '{name} buys you a drink to celebrate last week.', choices: [
    { label: 'Cheers', fx: { mood: 3, bond: 3 } }] },
  { id: 'skint', when: s => s.stats.money < 10, who: 'none', text: 'Your bank balance is looking grim.', choices: [
    { label: 'Ask home for a loan', fx: { money: 30, mood: -2 } },
    { label: 'Tighten your belt', fx: { mood: -1 } }] },
];
const onBreakWeek = w => w >= 12 && w <= 14;

// ------------------------------------------------------------ quests

// Targets from captains and yourself. Up to three at a time; a new one may
// come along each week. Finishing one gives the reward; running out of time
// costs 3 bond with whoever set it.
//   count: what's counted (see life.js), n: how many, weeks: time allowed
export const QUESTS = [
  { id: 'uduk3', from: 'uduk', when: s => !!s.uduk, count: 'udukWin', n: 3, weeks: 5, text: 'Win 3 games for Sheffield {team} in the next 5 weeks', reward: { bond: 8, form: 1 } },
  { id: 'franny3', from: 'franny', when: s => !!s.franny, count: 'frannyWin', n: 3, weeks: 6, text: 'Win 3 Franny games for {franny} in the next 6 weeks', reward: { bond: 8, form: 1 } },
  { id: 'pcqf', from: 'self', when: s => s.pcLeft >= 3, count: 'pcQuarter', n: 1, weeks: 6, text: 'Reach a PC quarter-final in the next 6 weeks', reward: { mood: 5, form: 2 } },
  { id: 'practise4', from: 'captain', when: s => true, count: 'practice', n: 4, weeks: 3, text: 'Practice 4 times in the next 3 weeks', reward: { bond: 6, finishing: 0.3, scoring: 0.3 } },
  { id: 'socials3', from: 'captain', when: s => true, count: 'social', n: 3, weeks: 4, text: 'Come to 3 socials in the next 4 weeks', reward: { bond: 6, social: 3 } },
  { id: 'avg', from: 'self', when: s => true, count: 'avgMatch', n: 1, weeks: 4, text: 'Average {avg}+ in a match in the next 4 weeks', reward: { mood: 4, form: 1 } },
  { id: 'rival', from: 'self', when: s => !!s.rival, count: 'beatRival', n: 1, weeks: 8, text: 'Beat {rival} the next time you play them', reward: { mood: 6, form: 2 } },
  { id: 'gold', from: 'self', when: s => true, count: 'gold', n: 1, weeks: 4, text: 'Get a gold medal in a practice drill in the next 4 weeks', reward: { mood: 3, scoring: 0.3 } },
  { id: 'oom10', from: 'self', when: s => s.week <= 20, count: 'oomTop10', n: 1, weeks: 6, text: 'Be in the top 10 on the Order of Merit within 6 weeks', reward: { mood: 5, social: 3 } },
  { id: 'study3', from: 'self', when: s => s.student && s.week <= 27, count: 'study', n: 3, weeks: 4, text: 'Study 3 times in the next 4 weeks', reward: { academics: 4, mood: 2 } },
];

// ------------------------------------------------------------ milestones

// Firsts and bests, each once a career.
export const MILESTONES = [
  { id: 'first_win', text: 'First win' },
  { id: 'ton80', text: 'First 180' },
  { id: 'ton_finish', text: 'First ton-plus checkout' },
  { id: 'avg50', text: 'First 50+ average in a match' },
  { id: 'avg60', text: 'First 60+ average in a match' },
  { id: 'avg70', text: 'First 70+ average in a match' },
  { id: 'pc_qf', text: 'First PC quarter-final' },
  { id: 'pc_final', text: 'First PC final' },
  { id: 'pc_win', text: 'First PC win' },
  { id: 'pc_win10', text: '10 PC wins' },
  { id: 'major', text: 'First major' },
  { id: 'uduk_C', text: 'Called up to Sheffield C' },
  { id: 'uduk_B', text: 'Called up to Sheffield B' },
  { id: 'uduk_A', text: 'Called up to Sheffield A' },
  { id: 'franny', text: 'Joined a Franny team' },
  { id: 'ovr50', text: 'Overall 50' },
  { id: 'ovr60', text: 'Overall 60' },
  { id: 'ovr70', text: 'Overall 70' },
  { id: 'ovr80', text: 'Overall 80' },
  { id: 'captain', text: 'Made captain' },
  { id: 'gold', text: 'First gold medal in practice' },
  { id: 'bestie', text: 'Made a best mate' },
  { id: 'rival', text: 'Got a rival' },
];

// ------------------------------------------------------------ the society

// Nights out with a theme: the social does 50% more and every captain +2.
export const NIGHTS = {
  1: { day: 2, name: 'Freshers\' social' },
  6: { day: 2, name: 'Halloween fancy dress social' },
  11: { day: 2, name: 'Christmas social' },
  22: { day: 5, name: 'Dartsity after-party' },
  30: { day: 5, name: 'Awards night' },
};

// Dartsity: Sheffield v Hallam, on the Saturday of week 22. Two qualifier
// days come first (the Friday and Saturday of week 20, the first week of
// February): a full-society knockout, best of 5 the whole way. Each day's
// winner goes, with the A captain and four of the captain's picks. On the
// night it's seven singles and four pairs, best of 3 legs: six wins it.
export const DARTSITY = { week: 22, qualWeek: 20, name: 'Dartsity', theirs: 'Hallam', level: 52, size: 7, picks: 4, winBy: 6 };

// The end-of-season awards, on awards night.
export const AWARDS = [
  { id: 'poty', name: 'Player of the Year', text: 'Top of the Order of Merit' },
  { id: 'fresher', name: 'Fresher of the Year', text: 'The best first year on the Order of Merit' },
  { id: 'improved', name: 'Most Improved', text: 'The biggest jump in overall this season (yours +12 or more)' },
  { id: 'uduk', name: 'UDUK Player of the Year', text: 'Won 65% or more of at least 10 UDUK games (otherwise the A team\'s best)' },
  { id: 'franny', name: 'Franny Player of the Year', text: 'Won 65% or more of at least 8 Franny games' },
  { id: 'social', name: 'Social Animal', text: 'Went to 95% or more of the socials' },
];

// Rumours in the news feed, about anyone.
export const RUMOURS = [
  '{name} has started turning up an hour early to PCs to get a board.',
  '{name} is trying a new stance. Early reviews are mixed.',
  '{name} has gone up to 24g darts.',
  '{name} and {name2} have been practising together most nights.',
  { text: '{name} has been asking around about getting into a Franny team.', who: 'low' },
  // Some only make sense for certain players: `who` is high (the society's
  // top 6 on average), mid (7th to 14th) or low (15th and below).
  { text: '{name} wants to be A team captain next year.', who: 'high' },
  { text: '{name} wants to be B team captain next year.', who: 'mid' },
  { text: '{name} wants to be C team captain next year.', who: 'low' },
  { text: '{name} reckons they\'re a shout for the A team this year.', who: 'mid' },
  { text: '{name} has been putting in extra hours trying to get into the C team.', who: 'low' },
  '{name} missed the last two socials. Dissertation, apparently.',
  '{name} took a leg off {name2} in practice and has mentioned it more than once.',
  '{name} has been doing checkout practice on the train home.',
  '{name} has fallen out with their flights and gone back to the old ones.',
  '{name} and {name2} are arguing about who has the better walk-on.',
  '{name} says the board at the Uni Arms is a touch high. Nobody has measured it.',
];
