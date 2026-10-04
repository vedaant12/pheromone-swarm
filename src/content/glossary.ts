/**
 * Glossary: one plain sentence per term, used by the Glossary page and by
 * inline definitions (<Term>) across the app. Keep sentences short and free of
 * jargon; the readability script scores this file.
 */
export interface GlossaryEntry {
  id: string;
  term: string;
  plain: string;
  /** Optional second sentence for readers who want the exact meaning. */
  technical?: string;
}

export const GLOSSARY: GlossaryEntry[] = [
  {
    id: 'swarm',
    term: 'Swarm',
    plain: 'A group of simple robots that work together without a leader, like ants in a colony.',
  },
  {
    id: 'pheromone',
    term: 'Pheromone',
    plain: 'A scent that ants leave on the ground so others can follow it; here it is a digital map the robots keep instead.',
    technical: 'Two layers: food scent (amber), laid on the way home from food, and home scent (blue), which points back to the nest.',
  },
  {
    id: 'nest',
    term: 'Nest',
    plain: 'The home base where robots start and where they bring food back to.',
  },
  {
    id: 'tick',
    term: 'Tick',
    plain: 'One step of the simulation, like one frame of a film.',
    technical: 'One tick stands for a fixed slice of real time set in the parameter file (an assumption shown on the Method page).',
  },
  {
    id: 'patch',
    term: 'Patch',
    plain: 'The small square of the scent map around a robot that it shares with its neighbours.',
  },
  {
    id: 'quantisation',
    term: 'Quantisation',
    plain: 'Rounding each number to one of a few fixed levels so it takes fewer bits to send, like saving a photo with fewer colours.',
    technical: 'An 8-bit value has 256 levels; float32 keeps about seven significant digits.',
  },
  {
    id: 'bit-depth',
    term: 'Bit depth',
    plain: 'How many bits each number uses: more bits mean finer detail and bigger messages.',
  },
  {
    id: 'float32',
    term: 'float32',
    plain: 'The usual way computers store a decimal number, using 32 bits each.',
  },
  {
    id: 'comms-radius',
    term: 'Comms radius',
    plain: 'How far a robot can talk: only robots inside this distance hear its messages.',
  },
  {
    id: 'send-rate',
    term: 'Send rate',
    plain: 'How many messages each robot sends every second.',
  },
  {
    id: 'bandwidth',
    term: 'Bandwidth',
    plain: 'How much data a radio can carry each second, like the width of a pipe.',
    technical: 'Measured here in kilobits per second (kbit/s); 1 kbit is 1,000 bits.',
  },
  {
    id: 'utilisation',
    term: 'Radio use',
    plain: 'The share of a radio’s usable capacity that the swarm’s messages take up; over 100% means messages get lost.',
  },
  {
    id: 'coverage',
    term: 'Coverage',
    plain: 'The share of the arena that at least one robot has visited.',
  },
  {
    id: 'recruitment',
    term: 'Recruitment',
    plain: 'A lost robot turning toward a neighbour whose message says it can smell food.',
  },
  {
    id: 'path-integration',
    term: 'Path integration',
    plain: 'Keeping track of where home is by counting your own steps and turns, as real ants do.',
  },
  {
    id: 'seed',
    term: 'Seed',
    plain: 'A number that fixes all the random choices, so the same seed always replays the same run.',
  },
  {
    id: 'delivery-ratio',
    term: 'Delivery ratio',
    plain: 'The share of messages that actually reached their neighbours instead of being lost on a busy channel.',
  },
];

export const GLOSSARY_BY_ID: Record<string, GlossaryEntry> = Object.fromEntries(GLOSSARY.map((g) => [g.id, g]));
