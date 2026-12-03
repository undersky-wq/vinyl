const labels=new Map(Object.entries({
  'Коллекция':'Collection',
  'Плейлист':'Playlist',
  'Библиотека':'Library',
  'Файлы':'Files',
  'Добавить файлы с компьютера':'Add files from this device',
  'Перетащи аудиофайлы сюда или нажми «Файлы».':'Drop audio files here or click Files.',
  'Нет новых аудиофайлов для библиотеки.':'No new audio files to add.',
  'Трек':'Track',
  'Исполнитель':'Artist',
  'Тональность':'Key',
  'Длина':'Duration',
  'Формат':'Format',
  'Размер':'Size',
  'Дека':'Deck',
  'Перетащить трек':'Drag track',
  'Поиск треков':'Search tracks',
  'Трек не загружен':'No track loaded',
  'ПЕРЕТАЩИ АУДИОФАЙЛ ИЛИ ВЫБЕРИ ТРЕК':'DROP AN AUDIO FILE OR CHOOSE A TRACK',
  'Выбери аудиофайл, например MP3 или WAV.':'Choose an audio file, such as MP3 or WAV.',
  'Загрузка трека':'Track loading',
  'Загружаем аудио…':'Downloading audio…',
  'Готовим трек…':'Preparing track…',
  'Строим волну…':'Building waveform…',
  'Не удалось загрузить трек':'Could not load track',
  'ВОЛНА НЕДОСТУПНА · ПОПРОБУЙ ВОСПРОИЗВЕДЕНИЕ':'WAVEFORM UNAVAILABLE · TRY PLAYING',
  'Текущий BPM':'Current BPM',
  'BPM ПРИ 0%':'ORIGINAL BPM',
  'Настройки BPM':'BPM settings',
  'Включить луп':'Enable loop',
  'Выйти из лупа':'Exit loop',
  '1 доля':'1 beat',
  '1 такт':'1 bar',
  '1-я доля здесь':'set first beat',
  'Загружаем коллекцию…':'Loading collection…',
  'Загружаем плейлист…':'Loading playlist…',
  'В этом списке нет треков с аудио.':'No playable tracks in this list.',
  'Не удалось загрузить треки Vinyl':'Could not load Vinyl tracks',
  'Не удалось сохранить порядок треков.':'Could not save track order.',
  'Не удалось сохранить анализ на сервере.':'Could not save analysis to the server.',
  'Анализировать библиотеку':'Analyze library',
  'Остановить анализ':'Stop analysis',
  'Анализ библиотеки уже готов.':'Library analysis is already complete.',
  'Анализ':'Analyzing',
  'Анализ завершён':'Analysis complete',
  'Анализ остановлен':'Analysis stopped',
  'Войди, чтобы открыть плейлист':'Sign in to open the playlist',
  'Ошибка анализа':'Analysis failed',
  'В очереди':'Queued',
  'Предыдущий трек':'Previous track',
  'Следующий трек':'Next track',
  'Играть':'Play',
  'Двойное нажатие: открыть файл':'Double-tap to open a file',
  'Открыть файл':'Open file',
  'Локальный режим: дважды нажми A или B, чтобы открыть файл. Для медиатеки нужен вход.':'Local preview: double-tap A or B to open a file. Sign in to use the library.',
  'Пауза':'Pause',
  'В начало трека':'Back to track start',
  'ГРОМКОСТЬ':'VOLUME',
  'Микшер громкости':'Mixer',
  'Переход между деками A и B':'Crossfade between decks A and B',
  'Начать запись сета':'Start recording mix',
  'Остановить запись':'Stop recording',
  'Подготавливаем запись…':'Preparing recording…',
  'Для записи MP3 открой сайт по HTTPS или через localhost.':'Open the site over HTTPS or on localhost to record MP3.',
  'Открыть запись':'Open recording',
  'Сохранённые записи':'Saved recordings',
  'Ошибка записи сета.':'Recording failed.',
  'Запись пуста.':'The recording is empty.',
  'Не удалось начать запись сета.':'Could not start recording.',
  'Длина лупа':'Loop length',
  'Уменьшить длину лупа':'Shorten loop',
  'Увеличить длину лупа':'Lengthen loop',
  'На одну долю назад':'Jump back one beat',
  'На одну долю вперёд':'Jump forward one beat',
  'Сохранять тональность':'Key Lock',
  'Сохранять тональность при изменении темпа':'Keep the original pitch when changing tempo',
  'Браузер не запустил коррекцию тональности':'The browser could not start pitch correction',
  'Громкость':'Volume',
  'Тональность трека':'Track key',
  'Изменение темпа и исходный BPM':'Tempo change and original BPM',
  'Волна трека':'Track waveform',
  'Обзор всего трека':'Full track overview',
  'Сетка ритма':'Beatgrid',
  'Начало такта здесь':'Set bar start here',
  'Сдвинуть сетку на 10 мс влево':'Move grid left by 10 ms',
  'Сдвинуть сетку на 10 мс вправо':'Move grid right by 10 ms',
  'Уменьшить волну':'Zoom out',
  'Увеличить волну':'Zoom in',
  'Масштаб волны':'Waveform zoom',
  'Уменьшить исходный BPM вдвое':'Halve original BPM',
  'Удвоить исходный BPM':'Double original BPM',
  'Отстучать BPM':'Tap BPM',
  'Нажми Tap минимум 4 раза в ритм':'Tap in time at least four times',
  'Нажимай в ритм':'Tap in time',
  'Притормозить':'Nudge slower',
  'Подтолкнуть':'Nudge faster',
  'Введи BPM от 40 до 300':'Enter a BPM between 40 and 300',
  'Оценка BPM · можно исправить':'Estimated BPM · editable',
  'BPM задан вручную':'Manual BPM',
  'Исходный BPM трека':'Original track BPM',
  'Определяем BPM…':'Analysing BPM…',
  'Загрузи трек':'Load a track',
  'BPM не определён · введи вручную':'BPM unavailable · enter it manually',
  'Не удалось декодировать трек · введи BPM вручную':'Could not decode track · enter BPM manually',
  'Большой файл · введи BPM вручную':'Large file · enter BPM manually',
  'ДЛИННЫЙ ТРЕК · ПЕРЕМОТКА ДОСТУПНА':'LONG TRACK · SEEKING AVAILABLE',
  'Не удалось загрузить коллекцию.':'Could not load the collection.',
  'Для сравнения фаз загрузи треки на обе деки':'Load both decks to compare beat phase',
  'Тяни вверх или вниз. Двойной щелчок возвращает 0 dB.':'Drag up or down. Double-click to reset to 0 dB.',
  'Пик после GAIN и EQ, до фейдера. Красный индикатор загорается при 0 dBFS.':'Peak after gain and EQ, before the fader. Red indicates 0 dBFS.',
  'Сетка применена, но браузер не сохранил её для следующего запуска.':'Grid applied. The browser could not save it for your next visit.',
  'Сначала добавь трек или включи демо.':'Load a track first.',
  'Не удалось воспроизвести трек. Попробуй MP3 или WAV либо нажми «Играть» ещё раз.':'Could not play the track. Try MP3 or WAV, or press Play again.',
  'Для воспроизведения нажми «Играть».':'Press Play to start playback.',
  'Не удалось продолжить воспроизведение.':'Could not resume playback.',
  'Для такого лупа недостаточно длины трека. Уменьши число долей.':'This track is too short for the loop. Choose fewer beats.',
  'До конца трека недостаточно долей для такого лупа.':'There are not enough beats left for this loop.',
  'Браузер не смог открыть этот аудиофайл. Выбери другой файл, например MP3 или WAV.':'The browser could not open this audio file. Try another MP3 or WAV.',
  'Для SYNC сначала загрузи и проанализируй оба трека.':'Load and analyse both tracks before using sync.',
  'Дождись анализа и загрузки обоих треков для SYNC.':'Wait for both tracks to load and finish analysis before using sync.',
  'Обнови плеер и загрузи оба трека заново для общих аудиочасов.':'Refresh the player and reload both tracks to share the audio clock.',
  'Для совмещения долей перейди дальше от начала или конца трека.':'Seek away from the start or end of the track to align beats.',
  'Недостаточно места до края трека для SYNC.':'Too close to the start or end of the track to sync.',
  'SYNC выключен: нужный темп вышел за ±8%.':'Sync turned off because the required tempo is outside ±8%.',
  'Не удалось включить SYNC':'Could not enable sync',
  'Некорректные границы лупа':'Invalid loop boundaries',
  'Дождись загрузки аудиобуфера':'Wait for the audio buffer to load',
}));

const dynamicLabels=[
  [/^Добавлено файлов: (\d+)$/u,'Files added: $1'],
  [/^(Включить луп|Выйти из лупа) · долей: (\d+)$/u,
    (_,action,beats)=>labels.get(action)+' · '+beats+(beats==='1'?' beat':' beats')],
  [/^(Анализ|Анализ завершён|Анализ остановлен): (\d+\/\d+)(?: · не обработано: (\d+))?$/u,
    (_,message,count,failed)=>labels.get(message)+': '+count+(failed?' · failed: '+failed:'')],
  [/^Дека ([AB])$/u,'Deck $1'],
  [/^Открыть файл, дека ([AB])$/u,'Open a file, deck $1'],
  [/^В начало трека, дека ([AB])$/u,'Back to the start of deck $1'],
  [/^Загрузить (.+) в деку ([AB])$/u,'Load $1 to deck $2'],
  [/^Не удалось загрузить аудио: (.+)$/u,'Could not load audio: $1'],
  [/^Текущий BPM деки ([AB])$/u,'Current BPM of deck $1'],
  [/^Пиковый уровень деки ([AB]) до фейдера$/u,'Pre-fader peak level of deck $1'],
  [/^(.+) · дека ([AB])$/u,'$1 · deck $2'],
  [/^Фаза деки ([AB]) относительно другой деки\. Слева — отстаёт, справа — опережает\.$/u,'Deck $1 beat phase. Left is behind, right is ahead.'],
  [/^Уменьшить темп на 0,25 процентного пункта, дека ([AB])$/u,'Decrease tempo by 0.25 percentage points, deck $1'],
  [/^Увеличить темп на 0,25 процентного пункта, дека ([AB])$/u,'Increase tempo by 0.25 percentage points, deck $1'],
  [/^Для совпадения BPM нужен темп ([^%]+)%, за пределами ±8%\.$/u,'Matching BPM requires $1%, outside the ±8% range.'],
  [/^BPM не совпадёт в диапазоне ±8%\. Для этих треков требуется ([^%]+)%\.$/u,'Matching these tracks requires $1%, outside the ±8% range.'],
  [/^SYNC: BPM и доля совмещены с декой ([AB])$/u,'Tempo and beat aligned with deck $1.'],
  [/^Загружаем (.+)…$/u,'Loading $1…'],
];

function english(value){
  const text=value?.trim();
  const label=labels.get(text);
  if(label)return label;
  const deckMessage=/^Дека ([AB]): (.+)$/u.exec(text??'');
  if(deckMessage)return 'Deck '+deckMessage[1]+': '+english(deckMessage[2]);
  for(const [pattern,replacement] of dynamicLabels)if(pattern.test(text??''))return text.replace(pattern,replacement);
  return value;
}

export function installDjLanguage(root){
  let locale='ru';
  const originals=new WeakMap();
  const attributes=new WeakMap();
  function translateAttribute(node,name){
    const before=node.getAttribute(name);
    if(before===null)return;
    const state=attributes.get(node)??{};
    const saved=state[name];
    const original=saved?.rendered===before?saved.original:before;
    const value=locale==='en'?english(original):original;
    state[name]={original,rendered:value};
    attributes.set(node,state);
    if(before!==value)node.setAttribute(name,value);
  }
  function translate(node){
    if(node.nodeType===Node.TEXT_NODE){
      if(node.parentElement?.closest('[data-control=track-artist], [data-control=track-title][data-loaded], .playlist-track__title'))return;
      const before=node.nodeValue;
      const saved=originals.get(node);
      const original=saved?.rendered===before?saved.original:before;
      const value=locale==='en'?english(original):original;
      if(before!==value)node.nodeValue=value;
      originals.set(node,{original,rendered:value});
    }else if(node.nodeType===Node.ELEMENT_NODE||node===root){
      if(node.matches?.('style, script'))return;
      if(node.nodeType===Node.ELEMENT_NODE){
        if(node.hasAttribute('title')){
          node.setAttribute('data-site-tooltip',node.getAttribute('title'));
          node.removeAttribute('title');
        }
        for(const name of ['aria-label','placeholder','data-site-tooltip'])translateAttribute(node,name);
      }
      for(const child of node.childNodes)translate(child);
    }
  }
  const observer=new MutationObserver(records=>{
    for(const record of records){
      if(record.type==='characterData'||record.type==='attributes')translate(record.target);
      else for(const node of record.addedNodes)translate(node);
    }
  });
  observer.observe(root,{subtree:true,childList:true,characterData:true,attributeFilter:['title','aria-label','placeholder','data-site-tooltip']});
  return {
    setLanguage(next){locale=next;translate(root);},
    dispose(){observer.disconnect();},
  };
}
