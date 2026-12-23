const openFilm = document.querySelector('.watch');
const film = document.querySelector('.film');
const player = film.querySelector('video');
const background = document.querySelector('.hero-media');
let resumeBackground = false;

openFilm.hidden = false;
openFilm.addEventListener('click', () => {
  resumeBackground = !background.paused;
  background.pause();
  film.showModal();
  player.play().catch(() => film.close());
});
film.querySelector('button').addEventListener('click', () => film.close());
player.addEventListener('ended', () => film.close());
film.addEventListener('close', () => {
  player.pause();
  player.currentTime = 0;
  if (resumeBackground) background.play().catch(() => {});
});
