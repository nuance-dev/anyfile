package org.example.movies

import java.io.FileReader
import static extension com.google.common.io.CharStreams.*

@Data class Movie {
	String title
	int year
	double rating
	Iterable<String> categories
}

class Movies {
	val movies = new FileReader('movies.csv').readLines.map [ line |
		val parts = line.split('  ').iterator
		new Movie(parts.next, Integer.parseInt(parts.next), Double.parseDouble(parts.next), parts.toList)
	]

	def best(int decade) {
		movies.filter[year / 10 * 10 == decade].sortBy[-rating].take(3)
	}

	def report(int decade) '''
		<h2>The best of the «decade»s</h2>
		<ol>
			«FOR movie : best(decade)»
				<li>«movie.title» («movie.year») «IF movie.rating > 9»★«ENDIF»</li>
			«ENDFOR»
		</ol>
	'''
}
