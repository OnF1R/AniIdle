# Реестр материалов и атрибуция

## Иллюстрации игры

Растровые материалы игры созданы генерацией для AniIdle. В реестре релизных портретов, спрайтов, эмоций и костюмов запись об источнике находится в `materials.sources` соответствующего JSON-профиля. Там указан источник `OpenAI ImageGen, создано для AniIdle`, атрибуция `AniIdle` и лицензия в формулировке `Условия OpenAI для созданных материалов`. Это сведения проекта; применимые условия использования определяются условиями сервиса для созданных материалов.

| Набор | Файлы в `web/content/assets/` | Количество | Использование |
|---|---|---:|---|
| Релизные жители | `iva`, `ruda`, `liora`, `nei`, `mira`, `sever`: `<id>.webp`, `<id>-thumb.webp`, `<id>-smile.webp`, `<id>-walk.webp`, `<id>-festival.webp` | 30 | Портрет, миниатюра, эмоция, прогулочный спрайт и праздничный костюм; состав релизных профилей задаёт [`web/content/index.json`](web/content/index.json). |
| Дополнительные NPC | `traveler-face.webp`, `traveler-festival.webp`, `traveler-walk.webp`, `weaver-face.webp`, `weaver-festival.webp`, `weaver-walk.webp` | 6 | Вспомогательные образы путника и ткача; они не входят в текущий релизный индекс жителей. |
| Регионы и поля боя | `region-0.webp`–`region-2.webp`, `field-0.webp`–`field-2.webp` | 6 | Фоны трёх областей и сцены боя. |
| Противники | `enemy-0.webp`–`enemy-2.webp` | 3 | Образы противников и боссов. |
| Экипировка | `gear-blade.webp`, `gear-bow.webp`, `gear-brooch.webp`, `gear-compass.webp`, `gear-dagger.webp`, `gear-key.webp`, `gear-scarf.webp`, `gear-spear.webp` | 8 | Иллюстрации типов предметов для каталога экипировки. |
| Навигация | `nav-map.webp`, `nav-people.webp`, `nav-stories.webp`, `nav-town.webp` | 4 | Значки основных разделов интерфейса. |
| Эффекты боя | `vfx-dew.webp`, `vfx-ember.webp`, `vfx-guard.webp`, `vfx-reaction.webp` | 4 | Отметки стихий, защита и реакция в бою. |
| Поселение | `street.webp`, `street-closed.webp` | 2 | Улица поселения и её закрытая/восстанавливаемая версия. |
| **Всего в каталоге** | `web/content/assets/` | **63** | Подсчёт файлов в текущей версии каталога. |

Профили персонажей содержат построчные источники для своих 30 материалов. Для остальных файлов выше источник и назначение сведены по текущему каталогу; отдельного встроенного манифеста `materials.sources` у этих групп нет. Для дальнейшего расширения следует дополнять реестр при добавлении файлов.

## Музыка и звук

Отдельных музыкальных или звуковых файлов в текущем решении нет. [`web/sound.mjs`](web/sound.mjs) синтезирует музыку и звуковые сигналы средствами Web Audio API при запуске игры. Внешняя запись или музыкальный материал для этой темы не заявлены.

## Исследовательские референсы

Следующие ссылки были предоставлены как визуальные и жанровые ориентиры. Они не являются файлами игры, не включены в каталог материалов и не заменяют атрибуцию игровых иллюстраций.

- Bistro Heroes — [страница на Malavida](https://malavida.com/en/soft/bistro-heroes/android/).
- Epic Seven — [публикация Stove](https://page.onstove.com/epicseven/global/view/9046385).
- AFK Journey — [пример изображения боя](https://www.talkandroid.com/wp-content/uploads/2024/04/battle-with-bandits-in-golden-secret-side-quest-AFK-Journey-461x1024.jpg).
- Fate/Grand Order — [статья Famitsu](https://www.famitsu.com/news/202305/02301722.html) и [официальная инструкция](https://fate-go.us/howto/pdf/How_to_Play_Fate_Grand_Order_Official_USA_Website.pdf).
- Genshin Impact — [публикация HoYoLAB об элементальных реакциях](https://www.hoyolab.com/article/187280).

Также для разработки был исследован переданный `gamedev-skills`; это вспомогательный материал по разработке, не игровой арт- или аудиоисточник.
