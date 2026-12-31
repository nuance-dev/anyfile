global css body m:0 ff:sans bg:warm1

tag Counter
	prop count = 0
	prop step = 1

	css .number fs:8xl fw:bold c:indigo6 @hover:pink6
	css button px:4 py:2 rd:lg bg:white bd:1px solid gray3

	def add n
		count += n
		emit('change', count)

	<self>
		<div.number> count
		<button @click=add(-step)> "Less"
		<button @click=add(step)> "More"
		if count > 9
			<p[c:gray5]> "That is quite a lot."

imba.mount do
	<main[d:vflex ja:center h:100vh]>
		<Counter count=3 @change=(do console.log e.detail)>
