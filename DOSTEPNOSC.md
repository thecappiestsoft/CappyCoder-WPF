# Dostępność: CappyCoder-WPF

Cel: WCAG 2.2, poziom AA. Wzorzec: cappy-a11y v1.
Ostatni przegląd: 2026-12-27 (axe-core w Chrome, skrypt przechodzący ekran startowy klawiszem Tab, szerokość 320 px czyli powiększenie 400%).

Czytnik ekranu (NVDA) i test ręczny: jeszcze nie wykonane.

Błędy WCAG w axe przed i po poprawkach: 1483 → 0. Liczone łącznie na 76 ekranach, po polsku i angielsku, przy 1280 i 320 px. Test automatyczny wykrywa tylko część problemów.

## Spełnione

- [x] Jest link „Przejdź do treści” (2.4.1)
- [x] Język strony zmienia się razem z PL/EN (3.1.1)
- [x] Sprawdzone okno ma nazwę, przejmuje fokus, zamyka się klawiszem Esc, oddaje fokus przyciskowi (2.4.3, 4.1.2)
- [x] Przybornik, drzewo projektu i lista elementów okna działają z klawiatury. Enter dodaje kontrolkę (2.1.1)
- [x] Z edytora kodu wychodzi się klawiszami Esc, a potem Tab (2.1.2)
- [x] Kartę pliku zamyka też Delete
- [x] Szare podpisy, numery wierszy i kolory składni mają czytelny kontrast
- [x] Menu i tabele mieszczą się na wąskim telefonie
- [x] Klawiatura na dalszych ekranach: skrypt przeszedł klawiszem Tab 19 ekranów. Nigdzie się nie zaciął, a każdy element ma nazwę (2.1.1, 2.1.2, 4.1.2)
- [x] Okna: Esc zamyka wszystkie sprawdzone okna (3) (2.1.2)

## Do zrobienia

- [ ] Test z NVDA i ręczny test klawiaturą.

## Znane ograniczenia

- Położenie kontrolki w oknie zmienia się strzałkami albo w panelu właściwości.

## Zgłaszanie problemów

Problemy z dostępnością: zakładka Issues w tym repozytorium albo kontakt przez cappysoft.pl.
