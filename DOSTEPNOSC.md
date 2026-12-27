# Dostępność: CappyCoder-WPF

Cel: WCAG 2.2, poziom AA. Wzorzec: cappy-a11y v1.
Ostatni przegląd: 2026-12-27 (axe-core w Chrome, klawiatura sprawdzona skryptem, szerokość 320 px czyli powiększenie 400%, czytanie kodu).

Czytnik ekranu (NVDA) i test ręczny: jeszcze nie wykonane.

Błędy WCAG w axe przed i po poprawkach: 1483 → 0. Liczone łącznie na 76 ekranach, po polsku i angielsku, przy 1280 i 320 px. Test automatyczny wykrywa tylko część problemów.

## Spełnione

- [x] Link „Przejdź do treści”, główny obszar strony, nagłówek i nazwa ekranu w tytule karty (1.3.1, 2.4.1, 2.4.2)
- [x] Język strony zmienia się razem z PL/EN (3.1.1)
- [x] Okna mają nazwę, zatrzymują w sobie fokus, zamyka je Esc, a fokus wraca na przycisk (2.1.2, 2.4.3, 4.1.2)
- [x] Pola, listy i przyciski mają nazwy, a wybrane przyciski mają stan (1.3.1, 4.1.2)
- [x] Kontrast tekstu co najmniej 4,5 : 1 na sprawdzonych ekranach (1.4.3)
- [x] Komunikaty są ogłaszane czytnikowi (4.1.3)
- [x] Przybornik, drzewo projektu i lista elementów okna działają z klawiatury. Enter dodaje kontrolkę (2.1.1)
- [x] Z edytora kodu wychodzi się klawiszami Esc, a potem Tab (2.1.2)
- [x] Kartę pliku zamyka też Delete
- [x] Szare podpisy, numery wierszy i kolory składni mają czytelny kontrast
- [x] Menu i tabele mieszczą się na wąskim telefonie

## Do zrobienia

- [ ] Test z NVDA i ręczny test klawiaturą.

## Znane ograniczenia

- Położenie kontrolki w oknie zmienia się strzałkami albo w panelu właściwości.

## Zgłaszanie problemów

Problemy z dostępnością: zakładka Issues w tym repozytorium albo kontakt przez cappysoft.pl.
