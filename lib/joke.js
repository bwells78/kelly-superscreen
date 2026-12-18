import Anthropic from '@anthropic-ai/sdk';
import { cacheGet, cacheSet } from './db.js';
import { JOKE_AUDIENCE, TZ } from './config.js';

// Used when there's no API key or the call fails. All tested on preschoolers.
const FALLBACK = [
  ['What do you call a dinosaur that is sleeping?', 'A dino-snore!'],
  ['Why did the cookie go to the doctor?', 'It felt crummy!'],
  ['What do you call a cow in an earthquake?', 'A milkshake!'],
  ['What did the ocean say to the beach?', 'Nothing. It just waved!'],
  ['Why do bees have sticky hair?', 'They use honeycombs!'],
  ['What do you call a sleeping bull?', 'A bulldozer!'],
  ['What is a cat’s favorite color?', 'Purr-ple!'],
  ['Why did the banana go to the doctor?', 'It wasn’t peeling well!'],
  ['What do you call a bear with no teeth?', 'A gummy bear!'],
  ['What did one plate say to the other?', 'Dinner is on me!'],
  ['Why can’t you give Elsa a balloon?', 'She will let it go!'],
  ['What does a cloud wear under its raincoat?', 'Thunderwear!'],
  ['What kind of tree fits in your hand?', 'A palm tree!'],
  ['Why did the teddy bear skip dessert?', 'It was already stuffed!'],
  ['What do you call a pig that does karate?', 'A pork chop!'],
  ['What animal needs to wear a wig?', 'A bald eagle!'],
  ['What did the little corn say to the mama corn?', 'Where is pop corn?'],
  ['How do you make an octopus laugh?', 'With ten-tickles!'],
  ['What has ears but cannot hear?', 'A cornfield!'],
  ['Why are fish so smart?', 'They live in schools!'],
  ['What do you call a fly with no wings?', 'A walk!'],
  ['What do frogs order at restaurants?', 'French flies!'],
  ['Why did the cow cross the road?', 'To get to the moo-vies!'],
  ['What is a snake’s favorite subject?', 'Hiss-tory!'],
  ['What do you call a dog magician?', 'A labracadabrador!'],
  ['What is brown and sticky?', 'A stick!'],
  ['Why did the bicycle fall over?', 'It was two tired!'],
  ['What do you call a train that sneezes?', 'Achoo-choo train!'],
  ['Where do sheep get haircuts?', 'At the baa-baa shop!'],
  ['What does a dinosaur use to pay the bill?', 'Tyrannosaurus checks!'],
  ['Why did the student eat his homework?', 'The teacher said it was a piece of cake!'],
  ['What do you call a cheese that is not yours?', 'Nacho cheese!'],
  ['What did the zero say to the eight?', 'Nice belt!'],
  ['Why did the cow go to space?', 'To see the moooon!'],
  ['What do elves learn in school?', 'The elf-abet!'],
  ['What do you call a bear in the rain?', 'A drizzly bear!'],
  ['How does a penguin build its house?', 'Igloos it together!'],
  ['What is a frog’s favorite drink?', 'Croak-a-cola!'],
  ['What do you call a duck that gets all A’s?', 'A wise quacker!'],
  ['What do you call a funny chicken?', 'A comedi-hen!'],
  ['Why did the chicken join a band?', 'It had the drumsticks!'],
  ['What kind of key opens a banana?', 'A mon-key!'],
  ['What do you get when you cross a snowman and a dog?', 'Frostbite!'],
  ['What do snowmen eat for breakfast?', 'Frosted Flakes!'],
  ['Where do snowmen keep their money?', 'In a snow bank!'],
  ['What falls in winter but never gets hurt?', 'Snow!'],
  ['What do you call a reindeer with no eyes?', 'No eye deer!'],
  ['What did the stamp say to the envelope?', 'Stick with me and we will go places!'],
  ['Why did the tomato turn red?', 'It saw the salad dressing!'],
  ['What is an astronaut’s favorite snack?', 'A launch-box lunch!'],
  ['How do you throw a party in space?', 'You planet!'],
  ['What did the sun say when it was introduced to the earth?', 'Pleased to heat you!'],
  ['Why did the moon skip dinner?', 'It was already full!'],
  ['What kind of music do planets like?', 'Nep-tunes!'],
  ['What do you call a shark that delivers toys?', 'Santa Jaws!'],
  ['What is a whale’s favorite game?', 'Swallow the leader!'],
  ['Where do fish keep their money?', 'In a river bank!'],
  ['Why did the crab never share?', 'Because it was shellfish!'],
  ['What do you call a dog that likes bubble baths?', 'A shampoodle!'],
  ['Why do dogs run in circles?', 'It is hard to run in squares!'],
  ['What do you call a cat that loves to bowl?', 'An alley cat!'],
  ['What do kittens like to eat for breakfast?', 'Mice Krispies!'],
  ['What do you call a lazy kangaroo?', 'A pouch potato!'],
  ['Why don’t elephants use computers?', 'They are afraid of the mouse!'],
  ['What is gray and goes round and round?', 'An elephant in a washing machine!'],
  ['Why did the owl invite friends over?', 'He didn’t want to be owl by himself!'],
  ['What do you call a pile of kittens?', 'A meow-ntain!'],
  ['What do you call a horse that lives next door?', 'A neigh-bor!'],
  ['What does a duck like to eat with soup?', 'Quackers!'],
  ['Why did the car get a sweater?', 'Because it had a cold engine!'],
  ['What is a race car’s favorite meal?', 'Fast food!'],
  ['What do you call a rabbit that tells jokes?', 'A funny bunny!'],
  ['What kind of shoes do frogs wear?', 'Open-toad sandals!'],
  ['Why are frogs so happy?', 'They eat whatever bugs them!'],
  ['What is a pirate’s favorite letter?', 'Arrrr!'],
  ['Why did the scarecrow win a prize?', 'He was outstanding in his field!'],
  ['What do you call a sad strawberry?', 'A blueberry!'],
  ['What is a pancake’s favorite sport?', 'Flipping!'],
  ['Why did the grape stop in the road?', 'It ran out of juice!'],
  ['What is orange and sounds like a parrot?', 'A carrot!'],
  ['What did the apple say to the orange?', 'Nothing. Apples can’t talk!'],
  ['Why did the egg hide?', 'It was a little chicken!'],
  ['What do you call a sleeping pizza?', 'A piz-zzzz-a!'],
  ['Why did the broom get a time-out?', 'It was sweeping in class!'],
  ['What do you call a dinosaur that crashes the car?', 'Tyrannosaurus wrecks!'],
  ['What do you call a T. rex with a sore toe?', 'A dino-sore!'],
  ['What do you call a ghost’s mom and dad?', 'Trans-parents!'],
  ['What does a tree do when it is ready to go home?', 'It leaves!'],
  ['What did the big flower say to the little flower?', 'Hi, bud!'],
  ['Why did the sun go to school?', 'To get brighter!'],
  ['What do clouds do when they get rich?', 'They make it rain!'],
  ['How does the ocean say hi?', 'It waves!'],
  ['What did the volcano say to its friend?', 'I lava you!'],
  ['What does a bee use to brush its hair?', 'A honeycomb!'],
  ['What do you call a bee that can’t make up its mind?', 'A maybe!'],
  ['Why was the ladybug so polite?', 'She was a lady!'],
  ['What do you call a snail on a ship?', 'A snailor!'],
  ['What is a worm’s favorite dessert?', 'Mud pie!'],
  ['Why did the spider go to the computer?', 'To check its website!'],
];

const SYSTEM = `You write one joke a day for ${JOKE_AUDIENCE}. It shows on the family's kitchen
display, and a grown-up may read it aloud.

Rules:
- A question-and-answer joke: a short setup question and a short punchline.
- A preschooler should get it: simple words, silly sounds, animals, food, vehicles, dinosaurs,
  space, bodies of water, weather. Puns are great if the pun is on a word a little kid knows.
- Gentle and kind. No potty humor, no scary or mean jokes, nothing about real people.
- Not one of the recent jokes you're given. Fresh is better than famous.
- Punchline ends with an exclamation point. One emoji that matches the joke.`;

const SCHEMA = {
  type: 'object',
  properties: { setup: { type: 'string' }, punchline: { type: 'string' }, emoji: { type: 'string' } },
  required: ['setup', 'punchline', 'emoji'],
  additionalProperties: false,
};

async function writeJoke(recent) {
  const client = new Anthropic();
  const res = await client.messages.create({
    model: 'claude-haiku-5-5',
    max_tokens: 2000,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: `Recent jokes, don't repeat:\n${recent.map((j) => `- ${j.setup}`).join('\n') || '(none)'}\n\nToday's joke?` }],
  });
  const text = res.content.find((b) => b.type === 'text')?.text;
  return JSON.parse(text);
}

// Two jokes a day (morning, and a fresh one at noon in the home time zone), remembered so we don't repeat.
const halfDay = () => (Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date())) < 12 ? 'am' : 'pm');

export async function jokeOfTheDay(today) {
  const slot = `${today}-${halfDay()}`;
  const hit = await cacheGet('joke');
  if (hit?.data?.slot === slot) return hit.data;
  const recent = hit?.data?.recent || [];
  let joke;
  if (process.env.ANTHROPIC_API_KEY) {
    try { joke = await writeJoke(recent); } catch (err) { console.error('joke failed:', err.message); }
  }
  if (!joke) {
    // Walk the list one per day, skipping anything shown recently.
    const seen = new Set(recent.map((j) => j.setup));
    const start = (Math.floor(Date.parse(today) / 86400000) * 2 + (slot.endsWith('pm') ? 1 : 0)) % FALLBACK.length;
    let n = start;
    for (let i = 0; i < FALLBACK.length && seen.has(FALLBACK[n][0]); i++) n = (n + 1) % FALLBACK.length;
    joke = { setup: FALLBACK[n][0], punchline: FALLBACK[n][1], emoji: '😄' };
  }
  const data = { date: today, slot, ...joke, recent: [{ setup: joke.setup }, ...recent].slice(0, 60) };
  await cacheSet('joke', data);
  return data;
}
