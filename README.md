# LUDO NEON – erster App-Prototyp

## Enthalten
- Responsive Web-App für Android und iPhone
- Installierbare PWA-Grundstruktur
- Futuristisches dunkles Neon-Design
- Lokales Spiel für 2–4 Personen auf einem Gerät mit 52 Rundkursfeldern und farbigen Heimwegen
- Würfel, Figuren, Schlagen und Siegbedingung
- Erste Supabase-Datenbankstruktur für Online-Räume

## Lokal starten
`index.html` kann direkt geöffnet werden. Für Service Worker/PWA bitte über einen lokalen Webserver oder HTTPS bereitstellen.

## Auf Android/iPhone installieren
Die App muss zuerst auf einer HTTPS-Adresse gehostet werden.
- Android/Chrome: Menü → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“
- iPhone/Safari: Teilen → „Zum Home-Bildschirm“

## Online-Modus – Entwicklungsstand v0.5
- Supabase-Projekt ist im Browser-Client konfiguriert (Projekt-URL und Publishable Key).
- Gast-Anmeldung über Supabase Auth.
- Online-Räume erstellen und per sechsstelligen Code beitreten.
- Lobby zeigt Mitspieler und aktualisiert die Spielerliste über Supabase Realtime.
- Raum- und Spielerlisten sind durch RLS-Leseregeln geschützt.

**Noch nicht fertig:** Die Online-Lobby ist angebunden, aber Online-Spielzüge, serverseitige Würfel-/Zugvalidierung, Spielstart, Wiederverbindung auf mehreren Geräten und ein öffentlicher Hosting-Deploy fehlen noch. Der lokale Spielmodus bleibt getrennt. Vor einem öffentlichen Start sind zusätzlich Missbrauchsschutz/CAPTCHA, Lasttests und eine Sicherheitsprüfung erforderlich.

## Nächste Entwicklungsstufen
1. Korrekte vollständige Regel-Engine inklusive Startfelder, Laufwege und Blockaden.
2. Online-Lobbys, Einladungslinks/-codes und Realtime-Züge.
3. Wiederbeitritt, Spielhistorie und optionale Profile.
4. Tests auf Android/iOS, Barrierefreiheit und Veröffentlichung.

## Regelstand Version 0.4
- Zugprüfung berücksichtigt jetzt Doppelfiguren-Blockaden: solche Felder dürfen weder betreten noch übersprungen werden.
- Exaktes Würfeln zum Erreichen des Ziels.
- Sichere Felder, Schlagen und Bonuswürfe sind im Prototyp berücksichtigt.
- Drei aufeinanderfolgende Sechsen beenden den Zug.

**Noch nicht produktionsreif:** Der Regelumfang muss gegen die konkrete Ludo-King-Regelvariante getestet werden. Online-Lobbys sind angebunden; synchronisierte Online-Partien sind noch nicht implementiert.

## Version 0.6 – Online-Spielrunde (Entwicklungsstand)
- Neue Migration `online-game-migration.sql` ergänzt serverseitige RPCs zum Starten einer Partie, Würfeln, Bewegen einer Figur und Überspringen nur dann, wenn kein Zug möglich ist.
- Würfelergebnis und Zugvalidierung liegen in PostgreSQL; Clients können den Würfel nicht selbst bestimmen.
- Online-Spielbrett wird aus dem synchronisierten JSON-Spielstand aufgebaut; Änderungen werden über Supabase Realtime verteilt.
- Gastgeber kann die Partie aus der Lobby starten; andere Spieler sehen das Brett nach der Statusänderung.

**Einrichtung:** Den Inhalt von `online-game-migration.sql` nach dem bereits ausgeführten v0.5-SQL im Supabase SQL Editor ausführen. Erst danach funktionieren Start, Würfeln und Figurenbewegung online.

**Noch nicht produktionsreif:** Der Regelabgleich mit allen Details der Ludo-King-Variante, Reconnect-/Abbruchbehandlung, Spielstart-Abstimmung, Rate-Limits/CAPTCHA, umfassende Tests auf mehreren Geräten und Hosting/Store-Veröffentlichung fehlen weiterhin. Die Online-Funktionen müssen im echten Supabase-Projekt getestet werden; ein erfolgreicher lokaler Syntaxcheck ersetzt keinen Live-Test.

## Version 0.8 – Design-Update
- Spielbrett um 90 Grad gedreht, damit der Startweg nach rechts ausgerichtet ist.
- Klassischeres Brett mit hellen Feldern und dezenter Neon-Identität.
- Heimfelder und Startbereiche visuell hervorgehoben.
- Regeltests: 5 Prüfungen erfolgreich.
- Online-Multiplayer wurde noch nicht vollständig auf mehreren Geräten verifiziert.
