using System;
using System.Collections;

namespace Particles
{
	struct Particle
	{
		public float x, y, dx, dy;

		public void Update() mut
		{
			x += dx;
			y += dy;
			dy += 0.1f;
		}
	}

	class Program
	{
		public static int Main(String[] args)
		{
			let particles = scope List<Particle>();
			defer Console.WriteLine("Done.");

			for (int i < 100)
				particles.Add(.() { dx = i * 0.01f, dy = -2 });

			for (var particle in ref particles)
				particle.Update();

			Console.WriteLine($"The first is at {particles[0].y}");
			return 0;
		}
	}
}
