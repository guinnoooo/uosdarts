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
  grinder: { name: 'Grinder', text: 'Lives on the practice board. Practice counts 20% more; socials do 25% less for your social standing.', practice: 1.2, social: 0.75 },
  butterfly: { name: 'Social butterfly', text: 'Knows everyone. Socials do 30% more for your social standing, bonds grow 25% faster, practice counts 10% less.', social: 1.3, bond: 1.25, practice: 0.9 },
  biggame: { name: 'Big-game player', text: 'Saves it for the big nights: +2 average in majors, cup ties, Dartsity and the Premier League.', big: 2 },
  clutch: { name: 'Clutch finisher', text: 'Better on the doubles than the trebles: +2% checkout rate, −1 average.', dbl: 0.02, avg: -1 },
  party: { name: 'Party animal', text: 'Pints help 25% more, socials lift your mood 50% more, but each social costs 1 more academics.', pints: 1.25, socialMood: 1.5, socialAcad: -1 },
  bookworm: { name: 'Bookworm', text: 'Studying counts 30% more and academics slip 0.5 less a week; socials do 20% less for your social standing.', study: 1.3, acadDecay: -0.5, social: 0.8 },
  steady: { name: 'Steady head', text: 'Mood moves your game half as much, up or down, and you only fall into a rut below 15 mood.', moodForm: 0.5, rut: 15 },
  showoff: { name: 'Show-off', text: 'Wins do 50% more for your form, but defeats hit your mood 50% harder.', formWin: 1.5, lossMood: 1.5 },
};

// Your course: how fast academics slip each week in term, and how much a
// study day counts.
export const COURSES = {
  arts: { name: 'Arts and Humanities', decay: 1.8, study: 1.1 },
  social: { name: 'Social Sciences', decay: 2, study: 1 },
  science: { name: 'Science', decay: 2.3, study: 1 },
  engineering: { name: 'Engineering', decay: 2.5, study: 0.95 },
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
//   text: a message out of the blue, once you're friends
export const PEOPLE = {
  joker: {
    name: 'Joker', practice: 0, study: -0.1, social: 0.05, bond: 1.1,
    yes: ['Go on then, but I\'m not buying the first round.', 'Only if you promise not to sulk when I win.'],
    no: ['Can\'t, I\'ve got a very important nap booked.', 'Not tonight, my darts are on strike.'],
    beat: ['I let you have that one. Don\'t tell anyone.', 'Enjoy it while it lasts.'],
    lost: ['Unlucky! Actually no, that was just bad.', 'Same time next week for another lesson?'],
    win: ['Carried you, obviously.', 'We should go pro.'],
    loss: ['We\'ll blame the board.', 'Chin up, at least we looked good.'],
    text: ['Saw a dart in the shop today and thought of you. It was bent.', 'Social\'s better when you\'re there. Barely.'],
  },
  grafter: {
    name: 'Grafter', practice: 0.15, study: 0.05, social: -0.05, bond: 1,
    yes: ['I\'m there. Bring your doubles.', 'Yes. Nine darts at the twenties first.'],
    no: ['Can\'t tonight, I\'m on the board at home.', 'Not today, I\'ve got a routine I\'m sticking to.'],
    beat: ['Fair play. Back to the board for me.', 'You earned that. I\'ll be better next time.'],
    lost: ['Keep at it. The practice shows.', 'Good game. Work on the finishing.'],
    win: ['That\'s the work paying off.', 'Good darts, partner.'],
    loss: ['We go again next week.', 'Not our night. Practice on Tuesday?'],
    text: ['Board\'s free at the Uni Arms tomorrow if you want it.', 'Tried your checkout route tonight. It works.'],
  },
  party: {
    name: 'Party', practice: -0.1, study: -0.15, social: 0.2, bond: 1.2,
    yes: ['Only if we go for one after.', 'Yes! Then the Springy, yes?'],
    no: ['I\'m still recovering from Wednesday.', 'Can\'t, pre-drinks.'],
    beat: ['Pint on me then. Well, one each.', 'You can buy the winner\'s round.'],
    lost: ['Drinks are on you for losing.', 'Don\'t worry, the social\'s the main event.'],
    win: ['Shots! No? Fine, pints.', 'That\'s a celebration.'],
    loss: ['At least the bar\'s still open.', 'Forget it, social time.'],
    text: ['Out tonight?', 'Cosy Joe\'s. Now. Bring everyone.'],
  },
  quiet: {
    name: 'Quiet one', practice: 0.05, study: 0.1, social: -0.1, bond: 0.9,
    yes: ['Alright.', 'Yeah, that\'d be nice.'],
    no: ['Maybe another time.', 'I\'m alright tonight, thanks.'],
    beat: ['Well played.', 'Good game.'],
    lost: ['Good game.', 'Thanks for the game.'],
    win: ['Nice one.', 'Good darts.'],
    loss: ['Next time.', 'Oh well.'],
    text: ['Good game on Monday.', 'Fancy a quiet practice sometime?'],
  },
  competitive: {
    name: 'Competitive', practice: 0.05, study: 0, social: 0, bond: 0.9, rival: true,
    yes: ['As long as we keep score.', 'Yes. Loser buys.'],
    no: ['I don\'t practise with the competition.', 'Busy. Working on beating you.'],
    beat: ['That won\'t happen again.', 'Lucky. We both know it.'],
    lost: ['Told you.', 'Better luck next time. You\'ll need it.'],
    win: ['Too good.', 'That\'s how it\'s done.'],
    loss: ['That was on you.', 'We should have won that.'],
    text: ['Looking forward to our next game.', 'Saw your average on Monday. Cute.'],
  },
  kind: {
    name: 'Kind', practice: 0.05, study: 0.05, social: 0.1, bond: 1.2,
    yes: ['Of course! When?', 'I\'d love to.'],
    no: ['Sorry, I can\'t tonight. Another day?', 'I\'ve got plans, but ask me again.'],
    beat: ['Well deserved, you played brilliantly.', 'That was great darts.'],
    lost: ['You\'ll get me next time, you were so close.', 'Don\'t be hard on yourself.'],
    win: ['Lovely darts, well done.', 'We make a good team.'],
    loss: ['We gave it everything.', 'Proud of that anyway.'],
    text: ['How are you getting on?', 'Good luck on Monday!'],
  },
  moaner: {
    name: 'Moaner', practice: -0.05, study: 0, social: -0.05, bond: 0.9,
    yes: ['Fine. The board there\'s rubbish though.', 'If I have to.'],
    no: ['Can\'t, my shoulder\'s gone.', 'Too cold to go out.'],
    beat: ['The oche was too short.', 'My flights were all over the place.'],
    lost: ['You\'d have won if the lights were better.', 'Those boards are awful.'],
    win: ['Don\'t know how we won that.', 'Should have been more comfortable.'],
    loss: ['Typical.', 'Never get the rub of the green.'],
    text: ['Did you see the state of the board on Monday?', 'My darts are playing up again.'],
  },
  veteran: {
    name: 'Old head', practice: 0.05, study: -0.05, social: 0.05, bond: 1,
    yes: ['Aye, I\'ll show you a thing or two.', 'Go on. I\'ve got time.'],
    no: ['Not tonight, lad.', 'Done my practice for the week.'],
    beat: ['Reminds me of me, that.', 'You\'re getting there.'],
    lost: ['Experience, that.', 'Stick at it. It took me years.'],
    win: ['Steady, that was.', 'Good partnership.'],
    loss: ['We\'ve had worse nights.', 'Shake it off.'],
    text: ['Tip: stay on the 20s. Don\'t chase the 19s.', 'Remember when the society had six members? I do.'],
  },
  keen: {
    name: 'Keen bean', practice: 0.15, study: 0, social: 0.1, bond: 1.15,
    yes: ['YES. I\'ll be there early!', 'Absolutely, can we do doubles?'],
    no: ['Argh, I can\'t! Next time for sure.', 'I really want to but I\'ve got a lab.'],
    beat: ['That was amazing, how do you do it?', 'Can you show me that finish?'],
    lost: ['I can\'t believe I won!', 'Was that a fluke? It felt like a fluke.'],
    win: ['WE DID IT!', 'Best night ever.'],
    loss: ['We\'ll smash it next time!', 'I\'ll practise all week.'],
    text: ['Are you going on Monday?', 'I hit my first ton-plus finish!'],
  },
  perfectionist: {
    name: 'Perfectionist', practice: 0.1, study: 0.15, social: -0.05, bond: 0.95,
    yes: ['Yes, if we do it properly.', 'Fine. Structured session, mind.'],
    no: ['I need to work on my setup shots alone.', 'Not tonight, my grip\'s off.'],
    beat: ['My rhythm was wrong. Well played though.', 'I need to fix my release.'],
    lost: ['Your follow-through\'s dropping. Just so you know.', 'Good game. You rushed the doubles.'],
    win: ['Acceptable.', 'We can do better, but fine.'],
    loss: ['We left three darts at doubles. Unacceptable.', 'Back to basics.'],
    text: ['Have you tried standing an inch further left?', 'I rewrote my checkout chart. Want a copy?'],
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
export const EVENTS = [
  { id: 'fair', when: s => s.year === 1 && s.week === 1, who: 'captain', text: 'The Darts Society stall at the Freshers\' Fair. {name} hands you a flyer and points at the board they\'ve set up.', choices: [
    { label: 'Sign up and have a throw', fx: { social: 3, bond: 4, mood: 2 } },
    { label: 'Take a flyer and keep walking', fx: {} }] },
  { id: 'flu', when: s => s.year === 1 && s.week >= 2 && s.week <= 4, who: 'none', text: 'Freshers\' flu. Everything aches and you sound like a foghorn.', choices: [
    { label: 'Stay in bed and rest it off', fx: { mood: -2, buff: -1 } },
    { label: 'Lemsip and soldier on', fx: { mood: -4, buff: -2, social: 1 } }] },
  { id: 'homesick', when: s => s.year === 1 && s.week >= 3 && s.week <= 8, who: 'none', text: 'You\'ve been missing home this week.', choices: [
    { label: 'Ring home', fx: { mood: 4 } },
    { label: 'Go to the social and take your mind off it', fx: { social: 2, mood: 2 } }] },
  { id: 'exams', when: s => s.week >= 27 && s.week <= 29 && s.student, who: 'friend', text: '{name} wants one more at the Springy tonight. Exams are days away.', choices: [
    { label: 'One more can\'t hurt', fx: { bond: 6, mood: 3, academics: -4 } },
    { label: 'Stay in and revise', fx: { academics: 3, bond: -2 } }] },
  { id: 'flights', when: s => !s.kit.flights, who: 'none', text: 'Your flights snap in the warm-up before Monday\'s PC.', choices: [
    { label: 'Buy a spare set from behind the bar (£4)', fx: { money: -4 } },
    { label: 'Tape them up and play', fx: { buff: -1.5 } }] },
  { id: 'hangover', when: s => s.wentOut, who: 'none', text: 'You wake up on Thursday with a banging head.', choices: [
    { label: 'Water, toast and a lie-in', fx: { mood: -2 } },
    { label: 'Hair of the dog (£4)', fx: { money: -4, mood: 2, buff: -1 } }] },
  { id: 'extension', when: s => s.student && s.week >= 5 && s.week <= 24, who: 'none', text: 'Your lecturer will give you an extension if you come to office hours on Wednesday evening, the same time as the social.', choices: [
    { label: 'Go to office hours', fx: { academics: 5, skip: 'social' } },
    { label: 'Skip it and go out', fx: { academics: -2, mood: 1 } }] },
  { id: 'deadline', when: s => s.student && s.week >= 6 && s.week <= 25 && s.stats.academics < 60, who: 'none', text: 'There\'s a deadline on Friday and you haven\'t started.', choices: [
    { label: 'Pull an all-nighter', fx: { academics: 6, mood: -4, buff: -1 } },
    { label: 'Ask for more time', fx: { academics: 2, mood: -1 } },
    { label: 'Ignore it', fx: { academics: -5, mood: 1 } }] },
  { id: 'studygroup', when: s => s.student && s.week >= 4 && s.week <= 27, who: 'friend', text: '{name} asks if you want to join their study group.', choices: [
    { label: 'Join in', fx: { academics: 4, bond: 4, mood: -1 } },
    { label: 'No thanks', fx: {} }] },
  { id: 'taxi', when: s => !!s.uduk, who: 'teammate', text: '{name} is skint and asks to borrow £10 for the taxi to the away match.', choices: [
    { label: 'Lend it', fx: { money: -10, bond: 6 } },
    { label: 'Say you\'re skint too', fx: { bond: -3 } }] },
  { id: 'flatboard', when: s => true, who: 'friend', text: '{name} has a board up in their flat and it\'s free tonight. Fancy a session?', choices: [
    { label: 'I\'m on my way', fx: { scoring: 0.3, bond: 4, mood: 1 } },
    { label: 'Not tonight', fx: {} }] },
  { id: 'trash', when: s => !!s.rival, who: 'rival', text: '{name} has been telling everyone you only won last time because they had an off night.', choices: [
    { label: 'Laugh it off', fx: { mood: 1 } },
    { label: 'Bite back in the group chat', fx: { form: 1, bond: -3, buff: 1 } }] },
  { id: 'birthday', when: s => !!s.bestie, who: 'bestie', text: 'It\'s {name}\'s birthday and everyone\'s out at Cosy Joe\'s.', choices: [
    { label: 'Go all out (£15)', fx: { money: -15, mood: 5, bond: 8, academics: -2 } },
    { label: 'Pop in for one (£4)', fx: { money: -4, bond: 3 } }] },
  { id: 'shift', when: s => !!s.job, who: 'none', text: '{job} are short-staffed on Saturday and offer you an extra shift.', choices: [
    { label: 'Take it', fx: { money: 'pay', mood: -2 } },
    { label: 'Turn it down', fx: {} }] },
  { id: 'shirts', when: s => s.week >= 3 && s.week <= 12 && !s.flags?.shirt, who: 'captain', text: 'The society shirts are in: £25 with your nickname on the back.', choices: [
    { label: 'Get one', fx: { money: -25, social: 4, mood: 2, flag: 'shirt' } },
    { label: 'Not this year', fx: {} }] },
  { id: 'praise', when: s => s.form >= 2, who: 'captain', text: '{name} says they\'ve been watching you lately and they like what they see.', choices: [
    { label: 'Thanks', fx: { form: 1, bond: 2, mood: 2 } }] },
  { id: 'short', when: s => !!s.uduk, who: 'captain', text: 'Word is {name} is struggling for players this week.', choices: [
    { label: 'Offer to help out', fx: { bond: 4 } },
    { label: 'Keep your head down', fx: {} }] },
  { id: 'party', when: s => true, who: 'none', text: 'Your flatmates are throwing a party the night before the PC.', choices: [
    { label: 'Join in', fx: { mood: 4, buff: -1.5 } },
    { label: 'Earplugs and an early night', fx: { mood: -1, buff: 0.5 } }] },
  { id: 'mentor', when: s => s.year >= 2, who: 'fresher', text: 'A fresher, {name}, asks if you\'ll show them how you practise your doubles.', choices: [
    { label: 'Show them', fx: { bond: 6, finishing: 0.2, mood: 2 } },
    { label: 'Too busy', fx: {} }] },
  { id: 'hotstreak', when: s => Math.random() < 0.5, who: 'none', text: 'You hit three 180s in practice at the Uni Arms. Something\'s clicking.', choices: [
    { label: 'Get in', fx: { form: 1, mood: 3 } }] },
  { id: 'walkon', when: s => s.me?.walkon, who: 'none', text: 'The Monday PC is playing walk-on songs this week. Do you want yours on?', choices: [
    { label: 'Obviously', fx: { mood: 2, social: 1 } },
    { label: 'No, I\'ll just walk on', fx: {} }] },
  { id: 'wallet', when: s => s.wentOut, who: 'none', text: 'You\'ve lost your wallet somewhere between the social and home.', choices: [
    { label: 'Cancel the cards and carry on', fx: { money: -15, mood: -3 } }] },
  { id: 'raffle', when: s => s.week >= 4, who: 'captain', text: '{name} asks you to help run the raffle at the social.', choices: [
    { label: 'Happy to', fx: { bond: 6, social: 2 } },
    { label: 'Make an excuse', fx: { bond: -2 } }] },
  { id: 'coach', when: s => !!s.uduk, who: 'none', text: 'UDUK is away at {uni} this week, on a coach.', choices: [
    { label: 'Back seat singalong', fx: { social: 3, mood: 3, team: 1 } },
    { label: 'Headphones in, get in the zone', fx: { buff: 0.5 } }] },
  { id: 'tungsten', when: s => s.kit.darts < 2, who: 'friend', text: '{name} lets you throw their tungstens. They feel lovely.', choices: [
    { label: 'Borrow them for the week', fx: { buff: 1, bond: 3 } },
    { label: 'Give them back', fx: {} }] },
  { id: 'chopmaster', when: s => s.week >= 5 && !onBreakWeek(s.week), who: 'none', text: 'Sam Wilkins is running Chopmaster at the social. Are you in?', choices: [
    { label: 'I\'m in (£8)', fx: { money: -8, mood: 4, social: 3, academics: -2, buff: -1 } },
    { label: 'I\'ll watch', fx: { social: -1 } }] },
  { id: 'neglect', when: s => !!s.bestie && (s.skipped || 0) >= 2, who: 'bestie', text: '{name} says they\'ve barely seen you lately.', choices: [
    { label: 'Make plans', fx: { bond: 5, mood: 2 } },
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
const onBreakWeek = w => (w >= 12 && w <= 14) || (w >= 26 && w <= 27);

// ------------------------------------------------------------ quests

// Targets from captains and yourself. Up to three at a time; a new one may
// come along each week. Finishing one gives the reward; running out of time
// costs 3 bond with whoever set it.
//   count: what's counted (see life.js), n: how many, weeks: time allowed
export const QUESTS = [
  { id: 'uduk3', from: 'uduk', when: s => !!s.uduk, count: 'udukWin', n: 3, weeks: 5, text: 'Win 3 games for Sheffield {team} in the next 5 weeks', reward: { bond: 8, form: 1 } },
  { id: 'franny3', from: 'franny', when: s => !!s.franny, count: 'frannyWin', n: 3, weeks: 6, text: 'Win 3 Franny games for {franny} in the next 6 weeks', reward: { bond: 8, form: 1 } },
  { id: 'pcqf', from: 'self', when: s => s.pcLeft >= 3, count: 'pcQuarter', n: 1, weeks: 6, text: 'Reach a PC quarter-final in the next 6 weeks', reward: { mood: 5, form: 2 } },
  { id: 'practise4', from: 'captain', when: s => true, count: 'practice', n: 4, weeks: 3, text: 'Practise 4 times in the next 3 weeks', reward: { bond: 6, finishing: 0.3, scoring: 0.3 } },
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
  20: { day: 5, name: 'Dartsity after-party' },
  30: { day: 5, name: 'Awards night' },
};

// Dartsity: Sheffield v Hallam, on a Saturday in week 20. The best 8 in the
// society by the A captain's rating go. Eight singles and four pairs, all
// best of three legs: seven wins it.
export const DARTSITY = { week: 20, name: 'Dartsity', theirs: 'Hallam', level: 52, size: 8 };

// The end-of-season awards, on awards night.
export const AWARDS = [
  { id: 'poty', name: 'Player of the Year', text: 'Top of the Order of Merit' },
  { id: 'fresher', name: 'Fresher of the Year', text: 'The best first year on the Order of Merit' },
  { id: 'improved', name: 'Most Improved', text: 'The biggest jump in overall this season (yours +12 or more)' },
  { id: 'uduk', name: 'UDUK Player of the Year', text: 'Won 65% or more of at least 10 UDUK games (otherwise the A team\'s best)' },
  { id: 'franny', name: 'Franny Player of the Year', text: 'Won 65% or more of at least 8 Franny games' },
  { id: 'social', name: 'Social Animal', text: 'Went to 85% or more of the socials' },
];

// Rumours in the news feed, about anyone.
export const RUMOURS = [
  'Word is {name} has been practising every night this week.',
  '{name} hit a 170 in practice and hasn\'t stopped talking about it.',
  '{name} has bought new darts. Again.',
  'Someone saw {name} practising at 2am.',
  '{name} says they\'re going to win the Ham Cup this year.',
  '{name} and {name2} have fallen out over the last board at the Uni Arms.',
  '{name} lost a bet and has to wear a fancy dress costume to the next PC.',
  '{name} reckons the board at the Beehive is an inch too high.',
];
