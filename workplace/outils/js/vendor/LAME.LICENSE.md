# LAME 3.100 (mp3.wasm)

`mp3.wasm` contient l'encodeur MP3 LAME 3.100 compilé en WebAssembly par le paquet
`wasm-media-encoders` 0.7.0 (licence MIT, voir `wasm-media-encoders.LICENSE.md`).

LAME est distribué sous licence GNU LGPL 2.0 ou ultérieure : https://lame.sourceforge.io/
Code source de LAME : https://sourceforge.net/projects/lame/files/lame/3.100/
Code source de la compilation WebAssembly : https://github.com/arseneyr/wasm-media-encoders

`mp3.wasm` est un fichier séparé, chargé à l'exécution par `js/audio.js` : il peut être
remplacé par une autre compilation de LAME sans toucher au reste de l'outil.
