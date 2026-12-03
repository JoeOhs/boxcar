/**
 * Well-known authors, including famous pen names, across fiction and non-fiction. The pen name
 * workshop warns when a name matches one of them, and the generator never suggests one. It is a
 * safeguard, not a search: no list can hold every author, so the workshop also gives the author
 * links to search for a name themselves.
 */
export const WELL_KNOWN_AUTHORS: string[] = `
J. K. Rowling|Robert Galbraith|Stephen King|Richard Bachman|Agatha Christie|Mary Westmacott|Dan Brown|James Patterson|
Nora Roberts|J. D. Robb|Danielle Steel|John Grisham|Lee Child|George R. R. Martin|J. R. R. Tolkien|C. S. Lewis|
Brandon Sanderson|Neil Gaiman|Terry Pratchett|Margaret Atwood|Toni Morrison|Ernest Hemingway|Jane Austen|Charles Dickens|
Mark Twain|George Orwell|Virginia Woolf|Leo Tolstoy|F. Scott Fitzgerald|Harper Lee|Suzanne Collins|Veronica Roth|
Rick Riordan|John Green|Colleen Hoover|Sally Rooney|Taylor Jenkins Reid|Emily Henry|Sarah J. Maas|Rebecca Yarros|
Paulo Coelho|Haruki Murakami|Gabriel García Márquez|Isabel Allende|Kazuo Ishiguro|Ian McEwan|Zadie Smith|Hilary Mantel|
Ken Follett|Michael Connelly|Harlan Coben|Gillian Flynn|Paula Hawkins|Tana French|Louise Penny|Anne Rice|Dean Koontz|
Clive Barker|Shirley Jackson|Mary Shelley|Bram Stoker|H. P. Lovecraft|Edgar Allan Poe|Isaac Asimov|Arthur C. Clarke|
Philip K. Dick|Ursula K. Le Guin|Frank Herbert|Orson Scott Card|Andy Weir|Douglas Adams|Ray Bradbury|Octavia E. Butler|
N. K. Jemisin|Robin Hobb|Patrick Rothfuss|Joe Abercrombie|Brent Weeks|Diana Gabaldon|Julia Quinn|Lisa Kleypas|
Debbie Macomber|Nicholas Sparks|Jojo Moyes|Kristin Hannah|Delia Owens|Celeste Ng|Liane Moriarty|Jodi Picoult|
Elena Ferrante|Michelle Obama|Malcolm Gladwell|Brené Brown|James Clear|Mark Manson|Yuval Noah Harari|Michael Lewis|
Walter Isaacson|Bill Bryson|Mary Roach|Robert Greene|Stephen Covey|Dale Carnegie|Napoleon Hill|Tim Ferriss|Simon Sinek|
Daniel Kahneman|Atul Gawande|Jon Krakauer|Erik Larson|Laura Hillenbrand|Tara Westover|Cheryl Strayed|Elizabeth Gilbert|
Anthony Bourdain|Julia Child|Ina Garten|Yotam Ottolenghi|Nigella Lawson|Samin Nosrat|Rick Steves|Paul Theroux|
Lemony Snicket|R. L. Stine|Roald Dahl|Dr. Seuss|Judy Blume|Beverly Cleary|Jeff Kinney|Dav Pilkey|Cassandra Clare|
Leigh Bardugo|Stephenie Meyer|Holly Black|Victoria Aveyard|Marissa Meyer|Philip Pullman|Lois Lowry|Kate DiCamillo|
Raymond Chandler|Dashiell Hammett|Arthur Conan Doyle|Dorothy L. Sayers|P. D. James|Ruth Rendell|Patricia Highsmith|
Thomas Harris|Tom Clancy|Robert Ludlum|Frederick Forsyth|John le Carré|Ian Fleming|Clive Cussler|Vince Flynn|Daniel Silva|
David Baldacci|Michael Crichton|Jack Higgins|Karin Slaughter|Tess Gerritsen|Patricia Cornwell|Kathy Reichs|Janet Evanovich|
Sue Grafton|Alexander McCall Smith|Richard Osman|Anthony Horowitz|Lucy Foley|Ruth Ware|Shari Lapena|Freida McFadden|
Alex Michaelides|Riley Sager|Philippa Gregory|Ken Kesey|Cormac McCarthy|Don DeLillo|Philip Roth|John Updike|Kurt Vonnegut|
Joseph Heller|J. D. Salinger|John Steinbeck|William Faulkner|Willa Cather|Edith Wharton|Louisa May Alcott|Charlotte Brontë|
Emily Brontë|Anne Brontë|George Eliot|Thomas Hardy|Oscar Wilde|James Joyce|Samuel Beckett|Fyodor Dostoevsky|Franz Kafka|
Albert Camus|Victor Hugo|Alexandre Dumas|Jules Verne|Chimamanda Ngozi Adichie|Chinua Achebe|Salman Rushdie|Arundhati Roy|
Khaled Hosseini|Amy Tan|Jhumpa Lahiri|Ocean Vuong|Brit Bennett|Colson Whitehead|Jesmyn Ward|Ta-Nehisi Coates|Maya Angelou|
James Baldwin|Alice Walker|Zora Neale Hurston|Sylvia Plath|Mary Oliver|Rupi Kaur|Amor Towles|Anthony Doerr|Donna Tartt|
Madeline Miller|V. E. Schwab|Erin Morgenstern|Susanna Clarke|R. F. Kuang|Becky Chambers|Martha Wells|Pierce Brown|
Blake Crouch|Ernest Cline|Hugh Howey|Scott Lynch|Mark Lawrence|Jim Butcher|Laurell K. Hamilton|Charlaine Harris|
Sherrilyn Kenyon|E. L. James|Sylvia Day|Ali Hazelwood|Abby Jimenez|Christina Lauren|Tessa Bailey|Mariana Zapata|
Elin Hilderbrand|Jennifer Weiner|Sophie Kinsella|Helen Fielding|Marian Keyes|Maeve Binchy|Rosamunde Pilcher|
Barbara Cartland|Georgette Heyer|Daphne du Maurier|Ann Patchett|Barbara Kingsolver|Jonathan Franzen|David Sedaris|
Mitch Albom|Dave Eggers|Michael Chabon|John Irving|Pat Conroy|Wally Lamb|Anne Tyler|Alice Munro|Margaret Mitchell|
Pearl S. Buck|Toni Cade Bambara|Gene Wolfe|Terry Brooks|Raymond E. Feist|David Eddings|Robert Jordan|Steven Erikson|
Christopher Paolini|Tamora Pierce|Anne McCaffrey|Marion Zimmer Bradley|Mercedes Lackey|Guy Gavriel Kay|Robert A. Heinlein|
Larry Niven|Dan Simmons|Iain M. Banks|Peter F. Hamilton|Alastair Reynolds|Kim Stanley Robinson|William Gibson|Neal Stephenson|
James S. A. Corey|John Scalzi|Lois McMaster Bujold|Connie Willis|Ted Chiang|Liu Cixin|Max Brooks|Joe Hill|Paul Tremblay|
Grady Hendrix|Stephen Graham Jones|Josh Malerman|Ira Levin|Peter Straub|James Herbert|Ramsey Campbell
`
  .split("|")
  .map((name) => name.trim())
  .filter(Boolean);
