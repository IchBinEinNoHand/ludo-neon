# BEYER LUDO 1.0

Kostenloses Ludo im bestätigten Neon-Design, für Handybildschirme im Hochformat. Das Spiel unterstützt genau zwei oder vier Personen, lokal auf einem Gerät oder online in privaten Räumen. Es gibt keine Werbung, Abos oder In-App-Käufe.

## Spielregeln

- Eine Sechs bringt eine Figur aus dem Haus auf das Startfeld.
- Zwei Figuren auf einem äußeren Feld bilden eine Blockade. Sie darf weder betreten noch übersprungen werden.
- Sterne und Startfelder sind sicher; auf anderen Feldern werden gegnerische Figuren geschlagen.
- Eine Sechs, ein Schlag oder das Erreichen des Ziels gibt einen weiteren Wurf. Drei Sechsen hintereinander beenden den Zug.
- Das Ziel muss mit einem exakten Wurf erreicht werden. Wer alle vier Figuren zuerst ins Ziel bringt, gewinnt.
- Im Zweierspiel sind Gelb und Grün die gegenüberliegenden Farben; das Viererspiel verwendet Gelb, Rot, Grün und Blau.

## Tests und Web-Build

Benötigt werden Node.js 24 und npm 12.

~~~sh
npm ci
npm test
npm run build
~~~

Der Regeltest prüft die vom Spiel verwendete Regel-Engine. Der Build legt das installierbare Web-Bundle in www/ ab.

## Android

Node.js 24, Java 21 und das Android SDK mit Plattform 37.2 und Build-Tools 37 werden zum Kompilieren benötigt.

~~~sh
npm ci
npm run android:debug
~~~

Die debug-signierte APK liegt danach unter android/app/build/outputs/apk/debug/app-debug.apk und lässt sich auf einem Android-Gerät installieren.

## iPhone und iPad

Für den nativen iOS-Build werden macOS und Xcode benötigt. Das Projekt liegt unter ios/App/App.xcodeproj; npx cap sync ios aktualisiert es mit dem Web-Bundle. Die App ist auf Hochformat festgelegt.

Die PWA kann zusätzlich über HTTPS in Safari geöffnet und über „Teilen → Zum Home-Bildschirm“ installiert werden. Auch Chrome auf Android kann die Web-App zum Startbildschirm hinzufügen. Das Web-Bundle zeigt bei Querformat eine Aufforderung zum Drehen; native Builds sperren die Geräteausrichtung.

## Privater Online-Modus

Online-Räume verwenden Supabase Auth, sechsstellige Einladungscodes, RLS und Realtime. Für einen frischen Supabase-Endpunkt zuerst supabase-schema.sql ausführen und danach online-game-migration.sql. Für das bereits eingerichtete Projekt genügt die Spiel-Migration nach dem vorhandenen v0.5-Schema. Die Migration verhindert neue Dreierspielräume, lehnt alte Dreierspielräume beim Start ab und ordnet Online-Farben wie auf dem Brett zu.

Der Gastgeber kann starten, sobald bei einem Zweierspiel beide und bei einem Viererspiel alle vier Plätze belegt sind. Das lokale Spiel läuft ohne Konto und bleibt nach dem ersten Laden offline spielbar. Online-Partien benötigen eine Netzwerkverbindung.

## Projektstruktur

- rules.js — gemeinsame Regel-Engine für Browser und Tests
- rules-test.js — reproduzierbare Prüfungen der Spielregeln
- app.js, index.html, style.css — Spiel, Bedienoberfläche und Neon-Brett
- android/, ios/ — Capacitor-Projekte für Android und iOS
- scripts/build.mjs — erstellt das Web-Bundle für PWA und native Projekte
- supabase-schema.sql, online-game-migration.sql — privater Online-Modus

Eine Store-Veröffentlichung und eine iOS-Signierung sind in diesem Projektstand nicht enthalten.
