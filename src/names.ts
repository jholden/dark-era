// Every soldier has a name and a hometown. They are dealt from the battle's seed, so nothing about them has to be sent.
import { randomFrom } from './map';
import type { Nation, Recruit } from './protocol';

interface People { first: string; last: string; towns: string } // lists parted by commas

const GERMAN_FIRST = 'Johann, Friedrich, Wilhelm, Karl, Heinrich, Georg, Christian, Ludwig, August, Gottfried, Andreas, Martin, Peter, Jakob, Michael, Christoph, Ernst, Daniel, Philipp, Adam, Matthias, Conrad, Anton, Ferdinand';
const GERMAN_LAST = 'Müller, Schmidt, Schneider, Fischer, Weber, Becker, Hoffmann, Koch, Richter, Klein, Wolf, Schröder, Neumann, Schwarz, Zimmermann, Braun, Krüger, Hartmann, Lange, Werner, Krause, Lehmann, Köhler, Vogel, Winkler, Lorenz';
const ARMIES: Record<Nation, People> = {
  france: {
    first: 'Jean, Pierre, Jacques, François, Louis, Antoine, Étienne, Nicolas, Joseph, Michel, Claude, Guillaume, Mathieu, Charles, André, Philippe, Baptiste, Laurent, Henri, Julien, Vincent, Gabriel, Denis, René',
    last: 'Moreau, Lefèvre, Girard, Roux, Fournier, Mercier, Dupont, Lambert, Bonnet, Rousseau, Garnier, Faure, Chevalier, Gauthier, Perrin, Morel, Renard, Marchand, Leclerc, Barbier, Dumont, Colin, Caron, Picard, Brun, Masson',
    towns: 'Lyon, Paris, Marseille, Bordeaux, Rouen, Nantes, Lille, Toulouse, Strasbourg, Dijon, Reims, Orléans, Grenoble, Metz, Amiens, Tours, Limoges, Nancy, Rennes, Avignon, Brest, Besançon',
  },
  britain: {
    first: 'Thomas, John, William, James, George, Robert, Henry, Edward, Samuel, Joseph, Daniel, Richard, Charles, Benjamin, Patrick, Michael, Hugh, Alexander, Duncan, Matthew, David, Peter, Isaac, Francis',
    last: 'Hughes, Carter, Fletcher, Baker, Cooper, Walsh, Murphy, Fraser, Campbell, Turner, Harris, Webb, Shaw, Mills, Barnes, Doyle, Kelly, Stewart, Grant, Evans, Price, Ward, Hobbs, Tanner, Marsh, Reed',
    towns: 'Bristol, London, York, Leeds, Norwich, Dublin, Cork, Glasgow, Edinburgh, Inverness, Cardiff, Swansea, Plymouth, Exeter, Lincoln, Derby, Manchester, Liverpool, Belfast, Aberdeen, Gloucester, Nottingham',
  },
  prussia: { first: GERMAN_FIRST, last: GERMAN_LAST, towns: 'Berlin, Potsdam, Königsberg, Breslau, Stettin, Magdeburg, Danzig, Halle, Frankfurt an der Oder, Memel, Elbing, Kolberg, Stralsund, Brandenburg, Liegnitz, Spandau, Küstrin, Tilsit' },
  russia: {
    first: 'Ivan, Pyotr, Vasily, Nikolai, Mikhail, Alexei, Fyodor, Dmitri, Stepan, Grigory, Yegor, Andrei, Pavel, Semyon, Yakov, Ilya, Maxim, Nikita, Timofei, Kuzma, Sergei, Anton, Trofim, Matvei',
    last: 'Smirnov, Ivanov, Kuznetsov, Popov, Sokolov, Lebedev, Kozlov, Novikov, Morozov, Volkov, Zaitsev, Pavlov, Semyonov, Golubev, Vinogradov, Bogdanov, Vorobyov, Fyodorov, Belov, Tarasov, Komarov, Orlov, Kiselyov, Makarov, Gusev, Titov',
    towns: 'Moscow, Tula, Smolensk, Saint Petersburg, Novgorod, Kazan, Yaroslavl, Kostroma, Pskov, Ryazan, Vladimir, Oryol, Kursk, Voronezh, Tver, Kaluga, Penza, Saratov, Vologda, Tambov',
  },
  austria: {
    first: 'Franz, Josef, Leopold, Anton, Johann, Karl, Ferdinand, Matthias, Georg, Michael, Ignaz, Sebastian, Alois, Lorenz, Florian, Stefan, Jakob, Martin, Andreas, Wenzel, Simon, Thomas, Xaver, Paul',
    last: 'Gruber, Huber, Wagner, Pichler, Steiner, Moser, Mayer, Hofer, Leitner, Berger, Fuchs, Eder, Brunner, Lang, Winkler, Haas, Koller, Wimmer, Novák, Svoboda, Dvořák, Szabó, Horváth, Egger, Maurer, Aigner',
    towns: 'Vienna, Graz, Linz, Salzburg, Innsbruck, Prague, Brünn, Olmütz, Pressburg, Buda, Klagenfurt, Laibach, Steyr, Krems, Wiener Neustadt, Pilsen, Budweis, Troppau',
  },
};
/** The foreigners each army hired: Poles, the King's German Legion, volunteers from all over Germany, the Russo-German Legion, and Croats from the border. */
const FOREIGNERS: Record<Nation, People> = {
  france: {
    first: 'Jan, Józef, Stanisław, Wojciech, Tomasz, Michał, Andrzej, Paweł, Piotr, Kazimierz, Antoni, Jakub, Franciszek, Marcin, Mateusz, Szymon, Ignacy, Wincenty, Adam, Maciej, Karol, Feliks, Łukasz, Walenty',
    last: 'Kowalski, Nowak, Wiśniewski, Wójcik, Kamiński, Lewandowski, Zieliński, Szymański, Woźniak, Dąbek, Kozłowski, Jankowski, Mazur, Krawczyk, Piotrowski, Grabowski, Zając, Pawlak, Michalski, Król, Wieczorek, Wróbel, Stępień, Górski',
    towns: 'Warsaw, Kraków, Poznań, Lublin, Toruń, Kalisz, Płock, Radom, Sandomierz, Kielce, Gniezno, Zamość',
  },
  britain: { first: GERMAN_FIRST, last: GERMAN_LAST, towns: 'Hanover, Göttingen, Celle, Lüneburg, Hameln, Stade, Osnabrück, Hildesheim, Verden, Einbeck, Nienburg, Uelzen' },
  prussia: { first: GERMAN_FIRST, last: GERMAN_LAST, towns: 'Leipzig, Dresden, Jena, Kassel, Hamburg, Bremen, Brunswick, Weimar, Erfurt, Rostock, Nuremberg, Schwerin' },
  russia: { first: GERMAN_FIRST, last: GERMAN_LAST, towns: 'Oldenburg, Riga, Reval, Lübeck, Kiel, Münster, Mainz, Würzburg, Stuttgart, Cologne, Bremen, Hamburg' },
  austria: {
    first: 'Ivan, Marko, Petar, Josip, Nikola, Luka, Stjepan, Juraj, Mato, Mihajlo, Jovan, Pavao, Antun, Ilija, Stevan, Franjo, Tomo, Filip, Grgur, Andrija, Martin, Đuro, Vuk, Miloš',
    last: 'Horvat, Kovačević, Babić, Marić, Jurić, Novak, Kovačić, Vuković, Knežević, Marković, Petrović, Matić, Tomić, Pavlović, Božić, Blažević, Grgić, Popović, Lončar, Perić, Radić, Šarić, Vidović, Jovanović',
    towns: 'Karlovac, Ogulin, Otočac, Gospić, Bjelovar, Petrinja, Glina, Slunj, Brod, Gradiška, Vinkovci, Zemun',
  },
};

export interface Person { name: string; town: string }

/** Deals out names for one battle. No two men of an army share one. */
export function namesFor(seed: number): (man: Recruit, nation: Nation) => Person {
  const decks = new Map<People, string[]>();
  return ({ id, type }, nation) => {
    const people = (type === 'mercenaries' ? FOREIGNERS : ARMIES)[nation], towns = people.towns.split(', ');
    if (!decks.has(people)) {
      const random = randomFrom(seed), last = people.last.split(', ');
      const every = people.first.split(', ').flatMap((first) => last.map((l) => ({ name: `${first} ${l}`, order: random() })));
      decks.set(people, every.sort((a, b) => a.order - b.order).map(({ name }) => name));
    }
    const deck = decks.get(people)!;
    return { name: deck[id % deck.length], town: towns[Math.floor(randomFrom(seed + id)() * towns.length)] };
  };
}
