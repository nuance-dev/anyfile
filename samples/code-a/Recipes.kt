package org.example.kitchen

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes

sealed interface Step {
    val time: Duration

    data class Chop(val what: String, override val time: Duration = 2.minutes) : Step
    data class Cook(val what: String, override val time: Duration) : Step
    data object Rest : Step { override val time = 5.minutes }
}

data class Recipe(val name: String, val steps: List<Step>) {
    val total get() = steps.fold(Duration.ZERO) { sum, step -> sum + step.time }
}

class RecipeBuilder(private val name: String) {
    private val steps = mutableListOf<Step>()
    fun chop(what: String) { steps += Step.Chop(what) }
    fun cook(what: String, time: Duration) { steps += Step.Cook(what, time) }
    fun rest() { steps += Step.Rest }
    fun build() = Recipe(name, steps)
}

fun recipe(name: String, block: RecipeBuilder.() -> Unit) = RecipeBuilder(name).apply(block).build()

fun main() = runBlocking {
    val dinner = listOf(
        recipe("Risotto") { chop("onion"); cook("rice", 18.minutes); rest() },
        recipe("Salad") { chop("tomatoes"); chop("basil") },
    )

    dinner.sortedByDescending { it.total }.map { dish ->
        async {
            delay(dish.total.inWholeMinutes * 10)
            println("${dish.name.padEnd(10)} ready after ${dish.total}")
        }
    }.awaitAll()
    println("Dinner!")
}
