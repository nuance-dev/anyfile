import SwiftUI

/// A circle that grows and shrinks at the pace of a calm breath.
struct BreathingCircle: View {
    @State private var isInhaling = false
    let pace: Duration

    private var gradient: AngularGradient {
        AngularGradient(colors: [.mint, .teal, .cyan, .mint], center: .center)
    }

    var body: some View {
        VStack(spacing: 40) {
            Circle()
                .fill(gradient)
                .frame(width: 220, height: 220)
                .scaleEffect(isInhaling ? 1.0 : 0.6)
                .shadow(color: .teal.opacity(0.4), radius: isInhaling ? 40 : 8)

            Text(isInhaling ? "Breathe in" : "Breathe out")
                .font(.title2.weight(.medium))
                .contentTransition(.opacity)
        }
        .task {
            while !Task.isCancelled {
                withAnimation(.easeInOut(duration: 4)) { isInhaling.toggle() }
                try? await Task.sleep(for: pace)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Breathing exercise")
    }
}

#Preview {
    BreathingCircle(pace: .seconds(4))
}
