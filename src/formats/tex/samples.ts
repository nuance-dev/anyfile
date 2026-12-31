import { parseBib } from './refs.ts';
/** Works that do not exist, one of each common kind, to show what a style does with them. */
export const WORKS = parseBib(`
@article{vale2019tides, author={Vale, Rowan and Holt, Mira}, title={Slow tides in shallow water}, journal={Journal of Quiet Physics}, year=2019, volume=12, number=3, pages={145--162}, month=mar, doi={10.0000/example.1}}
@book{holt2015, author={Holt, Mira}, title={A Short History of Measurement}, publisher={Harbour Press}, address={Lisbon}, year=2015, edition={Second}}
@inproceedings{okoro2021, author={Okoro, Ife and Vale, Rowan and Lindqvist, Sven}, title={Learning to listen: sound maps of small towns}, booktitle={Proceedings of the 8th Conference on Places}, editor={Marin, Ines}, year=2021, pages={33--41}, publisher={Meridian}, address={Oslo}}
@phdthesis{lindqvist2017, author={Lindqvist, Sven}, title={On the Shape of Snow}, school={University of the North}, year=2017}
@incollection{marin2008, author={Marin, Ines and Holt, Mira}, title={Bridges that sing}, booktitle={Structures and Sound}, editor={Okoro, Ife}, publisher={Harbour Press}, address={Lisbon}, year=2008, pages={77--98}, chapter=4}
@techreport{field2022, author={Field, Jonah and Okoro, Ife and Marin, Ines and Vale, Rowan}, title={Counting birds from the air}, institution={Institute of Open Skies}, year=2022, number={TR-14}, type={Technical Report}}
@misc{almanac2023, author={{The Almanac Group}}, title={An almanac of ordinary days}, year=2023, howpublished={Online}, url={https://example.org/almanac}}
`).refs;
