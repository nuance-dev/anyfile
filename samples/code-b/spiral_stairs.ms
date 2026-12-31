-- Builds a spiral staircase out of boxes
rollout stairsRollout "Spiral stairs" width:200
(
    spinner spnSteps "Steps:" range:[3, 200, 24] type:#integer
    spinner spnRise "Rise:" range:[1, 100, 18]
    spinner spnRadius "Radius:" range:[10, 1000, 120]
    button btnBuild "Build" width:160

    on btnBuild pressed do
    (
        undo "Spiral stairs" on
        (
            for i = 0 to spnSteps.value - 1 do
            (
                local angle = i * 15
                local b = box length:30 width:spnRadius.value height:4
                b.pivot = [-spnRadius.value / 2, 0, 0]
                b.pos = [0, 0, i * spnRise.value]
                rotate b (angleaxis angle [0, 0, 1])
                b.wirecolor = color 200 (120 + i * 4) 60
            )
        )
    )
)
createDialog stairsRollout
