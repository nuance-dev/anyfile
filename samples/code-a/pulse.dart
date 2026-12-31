import 'package:flutter/material.dart';

void main() => runApp(const MaterialApp(home: Pulse()));

/// A heart that beats faster every time you touch it.
class Pulse extends StatefulWidget {
  const Pulse({super.key});

  @override
  State<Pulse> createState() => _PulseState();
}

class _PulseState extends State<Pulse> with SingleTickerProviderStateMixin {
  int rate = 60;
  late final beat = AnimationController(vsync: this, duration: period)..repeat(reverse: true);

  Duration get period => Duration(milliseconds: 30000 ~/ rate);

  void hurry() => setState(() {
        rate = (rate + 10).clamp(60, 180);
        beat
          ..duration = period
          ..repeat(reverse: true);
      });

  @override
  void dispose() {
    beat.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: GestureDetector(
          onTap: hurry,
          child: Center(
            child: ScaleTransition(
              scale: Tween(begin: 0.9, end: 1.15).animate(beat),
              child: const Icon(Icons.favorite, size: 160, color: Colors.redAccent),
            ),
          ),
        ),
        bottomNavigationBar: Text('$rate beats a minute', textAlign: TextAlign.center),
      );
}
