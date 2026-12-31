// Every soldier has a name and a hometown. They are dealt from the battle's seed, so nothing about them has to be sent.
import { randomFrom } from './map';
import type { Nation, Recruit } from './protocol';

interface People { first: string; last: string; towns: string } // lists parted by commas. Each town comes with roughly how many thousands lived there around 1800

const GERMAN_FIRST = 'Johann, Friedrich, Wilhelm, Karl, Heinrich, Georg, Christian, Ludwig, August, Gottfried, Andreas, Martin, Peter, Jakob, Michael, Christoph, Ernst, Daniel, Philipp, Adam, Matthias, Conrad, Anton, Ferdinand';
const GERMAN_LAST = 'Müller, Schmidt, Schneider, Fischer, Weber, Becker, Hoffmann, Koch, Richter, Klein, Wolf, Schröder, Neumann, Schwarz, Zimmermann, Braun, Krüger, Hartmann, Lange, Werner, Krause, Lehmann, Köhler, Vogel, Winkler, Lorenz';
const ARMIES: Record<Nation, People> = {
  france: {
    first: 'Jean, Pierre, Jacques, François, Louis, Antoine, Étienne, Nicolas, Joseph, Michel, Claude, Guillaume, Mathieu, Charles, André, Philippe, Baptiste, Laurent, Henri, Julien, Vincent, Gabriel, Denis, René',
    last: 'Moreau, Lefèvre, Girard, Roux, Fournier, Mercier, Dupont, Lambert, Bonnet, Rousseau, Garnier, Faure, Chevalier, Gauthier, Perrin, Morel, Renard, Marchand, Leclerc, Barbier, Dumont, Colin, Caron, Picard, Brun, Masson',
    towns: 'Paris 547, Lyon 110, Marseille 111, Bordeaux 91, Rouen 87, Nantes 74, Lille 55, Toulouse 50, Strasbourg 49, Amiens 40, Orléans 36, Metz 32, Nancy 30, Besançon 30, Brest 27, Rennes 26, Tours 22, Avignon 21, Grenoble 21, Dijon 21, Limoges 21, Reims 20',
  },
  britain: {
    first: 'Thomas, John, William, James, George, Robert, Henry, Edward, Samuel, Joseph, Daniel, Richard, Charles, Benjamin, Patrick, Michael, Hugh, Alexander, Duncan, Matthew, David, Peter, Isaac, Francis',
    last: 'Hughes, Carter, Fletcher, Baker, Cooper, Walsh, Murphy, Fraser, Campbell, Turner, Harris, Webb, Shaw, Mills, Barnes, Doyle, Kelly, Stewart, Grant, Evans, Price, Ward, Hobbs, Tanner, Marsh, Reed',
    towns: 'London 959, Dublin 182, Edinburgh 83, Liverpool 82, Cork 80, Glasgow 77, Manchester 75, Bristol 61, Leeds 53, Plymouth 40, Norwich 36, Nottingham 29, Aberdeen 27, Belfast 20, Exeter 17, York 16, Derby 11, Inverness 9, Gloucester 8, Lincoln 7, Swansea 6, Cardiff 2',
  },
  prussia: { first: GERMAN_FIRST, last: GERMAN_LAST, towns: 'Berlin 172, Königsberg 55, Breslau 60, Danzig 40, Magdeburg 30, Potsdam 27, Stettin 22, Halle 20, Elbing 18, Frankfurt an der Oder 12, Stralsund 11, Brandenburg 10, Tilsit 10, Liegnitz 8, Memel 6, Küstrin 5, Kolberg 5, Spandau 5' },
  russia: {
    first: 'Ivan, Pyotr, Vasily, Nikolai, Mikhail, Alexei, Fyodor, Dmitri, Stepan, Grigory, Yegor, Andrei, Pavel, Semyon, Yakov, Ilya, Maxim, Nikita, Timofei, Kuzma, Sergei, Anton, Trofim, Matvei',
    last: 'Smirnov, Ivanov, Kuznetsov, Popov, Sokolov, Lebedev, Kozlov, Novikov, Morozov, Volkov, Zaitsev, Pavlov, Semyonov, Golubev, Vinogradov, Bogdanov, Vorobyov, Fyodorov, Belov, Tarasov, Komarov, Orlov, Kiselyov, Makarov, Gusev, Titov',
    towns: 'Moscow 230, Saint Petersburg 220, Kazan 40, Tula 30, Saratov 27, Oryol 25, Yaroslavl 24, Kursk 23, Tver 17, Kaluga 23, Voronezh 18, Tambov 15, Penza 13, Smolensk 12, Kostroma 10, Ryazan 8, Vologda 9, Pskov 7, Novgorod 6, Vladimir 5',
  },
  austria: {
    first: 'Franz, Josef, Leopold, Anton, Johann, Karl, Ferdinand, Matthias, Georg, Michael, Ignaz, Sebastian, Alois, Lorenz, Florian, Stefan, Jakob, Martin, Andreas, Wenzel, Simon, Thomas, Xaver, Paul',
    last: 'Gruber, Huber, Wagner, Pichler, Steiner, Moser, Mayer, Hofer, Leitner, Berger, Fuchs, Eder, Brunner, Lang, Winkler, Haas, Koller, Wimmer, Novák, Svoboda, Dvořák, Szabó, Horváth, Egger, Maurer, Aigner',
    towns: 'Vienna 231, Prague 76, Graz 31, Buda 25, Pressburg 21, Brünn 23, Linz 19, Salzburg 16, Laibach 11, Innsbruck 10, Klagenfurt 9, Olmütz 9, Steyr 8, Budweis 5, Pilsen 5, Wiener Neustadt 5, Krems 4, Troppau 7',
  },
};
/** The foreigners each army hired: Poles, the King's German Legion, volunteers from all over Germany, the Russo-German Legion, and Croats from the border. */
const FOREIGNERS: Record<Nation, People> = {
  france: {
    first: 'Jan, Józef, Stanisław, Wojciech, Tomasz, Michał, Andrzej, Paweł, Piotr, Kazimierz, Antoni, Jakub, Franciszek, Marcin, Mateusz, Szymon, Ignacy, Wincenty, Adam, Maciej, Karol, Feliks, Łukasz, Walenty',
    last: 'Kowalski, Nowak, Wiśniewski, Wójcik, Kamiński, Lewandowski, Zieliński, Szymański, Woźniak, Dąbek, Kozłowski, Jankowski, Mazur, Krawczyk, Piotrowski, Grabowski, Zając, Pawlak, Michalski, Król, Wieczorek, Wróbel, Stępień, Górski',
    towns: 'Warsaw 75, Kraków 25, Poznań 16, Lublin 9, Kalisz 7, Toruń 7, Płock 3, Sandomierz 2, Radom 2, Gniezno 3, Kielce 2, Zamość 4',
  },
  britain: { first: GERMAN_FIRST, last: GERMAN_LAST, towns: 'Hanover 17, Hildesheim 11, Lüneburg 10, Osnabrück 9, Göttingen 9, Celle 8, Hameln 5, Einbeck 5, Stade 4, Verden 3, Nienburg 3, Uelzen 2' },
  prussia: { first: GERMAN_FIRST, last: GERMAN_LAST, towns: 'Hamburg 117, Dresden 55, Bremen 36, Leipzig 32, Brunswick 28, Nuremberg 27, Kassel 18, Erfurt 17, Rostock 11, Schwerin 10, Weimar 7, Jena 4' },
  russia: { first: GERMAN_FIRST, last: GERMAN_LAST, towns: 'Hamburg 117, Cologne 42, Bremen 36, Riga 28, Lübeck 23, Mainz 22, Stuttgart 20, Würzburg 16, Münster 14, Reval 10, Kiel 7, Oldenburg 5' },
  austria: {
    first: 'Ivan, Marko, Petar, Josip, Nikola, Luka, Stjepan, Juraj, Mato, Mihajlo, Jovan, Pavao, Antun, Ilija, Stevan, Franjo, Tomo, Filip, Grgur, Andrija, Martin, Đuro, Vuk, Miloš',
    last: 'Horvat, Kovačević, Babić, Marić, Jurić, Novak, Kovačić, Vuković, Knežević, Marković, Petrović, Matić, Tomić, Pavlović, Božić, Blažević, Grgić, Popović, Lončar, Perić, Radić, Šarić, Vidović, Jovanović',
    towns: 'Zemun 7, Karlovac 4, Petrinja 3, Brod 3, Gradiška 2, Vinkovci 2, Bjelovar 2, Glina 2, Otočac 1, Gospić 1, Ogulin 1, Slunj 1',
  },
};

export interface Person { name: string; town: string }

const BIGGEST = 0.35; // share of an army that comes from its largest city
/** Picks a town with `chance` from 0 to 1. Outside the largest city, the more people live there, the more soldiers come from it. */
function homeIn(towns: string, chance: number): string {
  const places = towns.split(', ').map((place) => { const gap = place.lastIndexOf(' '); return { name: place.slice(0, gap), people: Number(place.slice(gap)) }; });
  const [capital, ...others] = places.sort((a, b) => b.people - a.people);
  if (chance < BIGGEST) return capital.name;
  let left = ((chance - BIGGEST) / (1 - BIGGEST)) * others.reduce((sum, { people }) => sum + people, 0);
  return (others.find(({ people }) => (left -= people) < 0) ?? capital).name;
}
/** Deals out names for one battle. No two men of an army share one. */
export function namesFor(seed: number): (man: Recruit, nation: Nation) => Person {
  const decks = new Map<People, string[]>();
  return ({ id, type }, nation) => {
    const people = (type === 'mercenaries' ? FOREIGNERS : ARMIES)[nation];
    if (!decks.has(people)) {
      const random = randomFrom(seed), last = people.last.split(', ');
      const every = people.first.split(', ').flatMap((first) => last.map((l) => ({ name: `${first} ${l}`, order: random() })));
      decks.set(people, every.sort((a, b) => a.order - b.order).map(({ name }) => name));
    }
    const deck = decks.get(people)!;
    return { name: deck[id % deck.length], town: homeIn(people.towns, randomFrom(seed + id)()) };
  };
}

const PAINTINGS = [
  'The Weight of Smoke', 'What the Drums Forgot', 'A Silence Made of Iron', 'The Hour Without Birds', 'Red Is Also a Season', 'Where the Sky Knelt',
  'All the Clocks at Once', 'An Argument with Thunder', 'The Color of Leaving', 'Ash, Then Morning', 'Hymn for a Broken Line', 'The Long Second',
  'Every Road Is a River', 'Gravity of Banners', 'Half of the Sun', 'The Earth Remembers Boots', 'Nocturne in Powder and Brass', 'What the Smoke Kept',
  'A Garden of Bayonets', 'The Last Honest Light', 'Mercy, Unfinished', 'Study in Falling', 'The Quiet After Everything', 'Bells Under Water',
  'No One Owns the Wind', 'Ten Thousand Heartbeats', 'The Hill That Dreamed', 'Fever of the Horizon', 'A Door in the Fire', 'Beneath the Louder Sky',
  'Letters Never Sent', 'The Arithmetic of Courage', 'Storm Wearing a Crown', 'Salt and Glory', 'The Patience of Cannons', 'Tomorrow Was Here',
  'Echo with Horses', 'The Bright Undoing', 'Winter of a Single Day', 'Anatomy of a Roar', 'The Shape of Almost', 'Gold on a Dark Tide',
  'Where Maps End', 'The Unnamed Color', 'A Prayer in Lead', 'Dust Learning to Fly', 'The Dance of Straight Lines', 'Heaven, Slightly Burned',
  'Still Life with Thunder', 'The Hunger of Flags', 'One Breath from Legend', 'Velvet and Ruin', 'The Moon Looked Away', 'Composition in Grief and Gold',
  'Sleepless Kingdom', 'A Tide of Men', 'The Fire Between Words', 'Oblivion in Blue', 'Something Like Dawn', 'The Crown of Nettles',
  'Requiem for a Straight Line', 'Embers of an Empire', 'The Edge of the Known', 'Sorrow Rides at Noon', 'The Unwritten Mile', 'Vertigo of Victory',
  'A Theory of Lightning', 'The Silence Won', 'Rust and Resurrection', 'When the Field Exhaled', 'The Hollow Trumpet', 'Infinity, with Muskets',
  'Shadow of a Larger Sun', 'The Day Kept Falling', 'Ghosts in Good Order', 'The Sound of White', 'Glass Horizon', 'A Cathedral of Smoke',
  'The Beautiful Mistake',
];
let unused: string[] = [];
/** A title for a painting. None comes back before all the others have been used. */
export function nameForPainting(): string {
  if (!unused.length) unused = [...PAINTINGS];
  return unused.splice(Math.floor(Math.random() * unused.length), 1)[0];
}
