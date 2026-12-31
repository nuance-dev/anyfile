--
-- PostgreSQL database dump
--

\restrict jOV5Pht5ztO8brXWqJl9sKs5xY3CdVIlAfBWkA65qciOhVti9T6Mk90if3Ficss

-- Dumped from database version 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)
-- Dumped by pg_dump version 16.16 (Ubuntu 16.16-0ubuntu0.24.04.1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: kind; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.kind AS ENUM (
    'Rocky',
    'Gas giant',
    'Ice giant'
);


ALTER TYPE public.kind OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: missions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.missions (
    id integer NOT NULL,
    name text,
    agency text,
    launched date,
    target text,
    crewed boolean,
    note text,
    tags text[],
    extra jsonb
);


ALTER TABLE public.missions OWNER TO postgres;

--
-- Name: TABLE missions; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON TABLE public.missions IS 'A few of the great ones';


--
-- Name: firsts; Type: VIEW; Schema: public; Owner: postgres
--

CREATE VIEW public.firsts AS
 SELECT id,
    name,
    agency,
    launched,
    target,
    crewed,
    note,
    tags,
    extra
   FROM public.missions
  WHERE (note ~~ '%irst%'::text);


ALTER VIEW public.firsts OWNER TO postgres;

--
-- Name: missions_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.missions_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.missions_id_seq OWNER TO postgres;

--
-- Name: missions_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: postgres
--

ALTER SEQUENCE public.missions_id_seq OWNED BY public.missions.id;


--
-- Name: moons; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.moons (
    name text,
    planet_id integer,
    radius_km numeric(6,1),
    discovered integer,
    discoverer text
);


ALTER TABLE public.moons OWNER TO postgres;

--
-- Name: planets; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.planets (
    id integer NOT NULL,
    name text NOT NULL,
    kind public.kind,
    radius_km numeric(8,1),
    mass numeric,
    day_hours double precision,
    year_days real,
    moons integer,
    rings boolean,
    discovered date
);


ALTER TABLE public.planets OWNER TO postgres;

--
-- Name: missions id; Type: DEFAULT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.missions ALTER COLUMN id SET DEFAULT nextval('public.missions_id_seq'::regclass);


--
-- Data for Name: missions; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.missions (id, name, agency, launched, target, crewed, note, tags, extra) FROM stdin;
1	Sputnik 1	USSR	1957-10-04	Earth	f	The first artificial satellite. It beeped for three weeks.	{space,1957}	{"line\\nbreak": "tab\\there"}
2	Vostok 1	USSR	1961-04-12	Earth	t	First human in space: one orbit in 108 minutes.	{space,1961}	{"line\\nbreak": "tab\\there"}
3	Mariner 4	NASA	1964-11-28	Mars	f	The first close pictures of Mars.	{space,1964}	{"line\\nbreak": "tab\\there"}
4	Apollo 11	NASA	1969-07-16	Moon	t	First people on the Moon, on 20 July.	{space,1969}	{"line\\nbreak": "tab\\there"}
5	Venera 7	USSR	1970-08-17	Venus	f	First soft landing on another planet.	{space,1970}	{"line\\nbreak": "tab\\there"}
6	Pioneer 10	NASA	1972-03-03	Jupiter	f	First through the asteroid belt.	{space,1972}	{"line\\nbreak": "tab\\there"}
7	Mariner 10	NASA	1973-11-03	Mercury	f	First visit to Mercury.	{space,1973}	{"line\\nbreak": "tab\\there"}
8	Viking 1	NASA	1975-08-20	Mars	f	Worked on the surface for more than six years.	{space,1975}	{"line\\nbreak": "tab\\there"}
9	Voyager 2	NASA	1977-08-20	Neptune	f	Still the only visitor to Uranus and Neptune.	{space,1977}	{"line\\nbreak": "tab\\there"}
10	Voyager 1	NASA	1977-09-05	Saturn	f	The farthest thing people have made.	{space,1977}	{"line\\nbreak": "tab\\there"}
11	Galileo	NASA	1989-10-18	Jupiter	f	First to orbit Jupiter.	{space,1989}	{"line\\nbreak": "tab\\there"}
12	Hubble	NASA / ESA	1990-04-24	Deep space	f	Repaired in orbit in 1993.	{space,1990}	{"line\\nbreak": "tab\\there"}
13	Cassini–Huygens	NASA / ESA / ASI	1997-10-15	Saturn	f	Landed a probe on Titan in 2005.	{space,1997}	{"line\\nbreak": "tab\\there"}
14	Rosetta	ESA	2004-03-02	67P/Churyumov–Gerasimenko	f	First landing on a comet.	{space,2004}	{"line\\nbreak": "tab\\there"}
15	New Horizons	NASA	2006-01-19	Pluto	f	Flew past Pluto in July 2015.	{space,2006}	{"line\\nbreak": "tab\\there"}
16	Chandrayaan-3	ISRO	2023-07-14	Moon	f	First landing near the lunar south pole.	{space,2023}	{"line\\nbreak": "tab\\there"}
17	Hayabusa2	JAXA はやぶさ2	2014-12-03	Ryugu	f	Brought back 5.4 g of an asteroid.	{space,2014}	{"line\\nbreak": "tab\\there"}
18	James Webb	NASA / ESA / CSA	2021-12-25	Deep space	f	A mirror 6.5 metres wide.	{space,2021}	{"line\\nbreak": "tab\\there"}
\.


--
-- Data for Name: moons; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.moons (name, planet_id, radius_km, discovered, discoverer) FROM stdin;
Moon	3	1737.4	\N	\N
Phobos	4	11.1	1877	Asaph Hall
Deimos	4	6.2	1877	Asaph Hall
Io	5	1821.6	1610	Galileo Galilei
Europa	5	1560.8	1610	Galileo Galilei
Ganymede	5	2634.1	1610	Galileo Galilei
Callisto	5	2410.3	1610	Galileo Galilei
Amalthea	5	83.5	1892	Edward Barnard
Mimas	6	198.2	1789	William Herschel
Enceladus	6	252.1	1789	William Herschel
Tethys	6	531.1	1684	Giovanni Cassini
Dione	6	561.4	1684	Giovanni Cassini
Rhea	6	763.8	1672	Giovanni Cassini
Titan	6	2574.7	1655	Christiaan Huygens
Hyperion	6	135.0	1848	William Bond
Iapetus	6	734.5	1671	Giovanni Cassini
Miranda	7	235.8	1948	Gerard Kuiper
Ariel	7	578.9	1851	William Lassell
Umbriel	7	584.7	1851	William Lassell
Titania	7	788.4	1787	William Herschel
Oberon	7	761.4	1787	William Herschel
Triton	8	1353.4	1846	William Lassell
Nereid	8	170.0	1949	Gerard Kuiper
Proteus	8	210.0	1989	Voyager 2
\.


--
-- Data for Name: planets; Type: TABLE DATA; Schema: public; Owner: postgres
--

COPY public.planets (id, name, kind, radius_km, mass, day_hours, year_days, moons, rings, discovered) FROM stdin;
1	Mercury	Rocky	2439.7	0.33	4222.6	88	0	f	\N
2	Venus	Rocky	6051.8	4.87	2802	224.7	0	f	\N
3	Earth	Rocky	6371.0	5.97	24	365.2	1	f	\N
4	Mars	Rocky	3389.5	0.642	24.7	687	2	f	\N
5	Jupiter	Gas giant	69911.0	1898	9.9	4331	95	t	\N
6	Saturn	Gas giant	58232.0	568	10.7	10747	146	t	\N
7	Uranus	Ice giant	25362.0	86.8	17.2	30589	28	t	1781-03-13
8	Neptune	Ice giant	24622.0	102	16.1	59800	16	t	1846-09-23
\.


--
-- Name: missions_id_seq; Type: SEQUENCE SET; Schema: public; Owner: postgres
--

SELECT pg_catalog.setval('public.missions_id_seq', 18, true);


--
-- Name: missions missions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.missions
    ADD CONSTRAINT missions_pkey PRIMARY KEY (id);


--
-- Name: planets planets_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.planets
    ADD CONSTRAINT planets_pkey PRIMARY KEY (id);


--
-- Name: moons moons_planet_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.moons
    ADD CONSTRAINT moons_planet_id_fkey FOREIGN KEY (planet_id) REFERENCES public.planets(id);


--
-- PostgreSQL database dump complete
--

\unrestrict jOV5Pht5ztO8brXWqJl9sKs5xY3CdVIlAfBWkA65qciOhVti9T6Mk90if3Ficss

