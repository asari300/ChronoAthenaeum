import { mapFiles } from '../../../lib/map';

export async function getStaticPaths() {
	return [...(await mapFiles())].map(([file, body]) => ({ params: { file }, props: { body } }));
}
export const GET = ({ props }: { props: { body: unknown } }) =>
	new Response(JSON.stringify(props.body), { headers: { 'content-type': 'application/json; charset=utf-8' } });
